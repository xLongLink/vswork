/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! The impact graph. Every runtime declaration of every module is a node; node 0 of a module is
//! its initializer. Edges point from a node to what it depends on: the declarations it references
//! (resolved through re-export chains), and for initializers, the modules they load.

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;
use std::sync::Arc;

use anyhow::Result;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::analyze::{FileFacts, IMPLICIT_METHODS, name_ids};
use crate::config::{Classification, Config, Role};
use crate::worker::Worker;

#[derive(Clone)]
pub struct Entry {
	pub path: Arc<str>,
	pub oid: Arc<str>,
	pub class: Classification,
	pub facts: Option<Arc<FileFacts>>,
}

/// The files of one commit, sorted by path.
#[derive(Clone, Default)]
pub struct Snapshot {
	pub entries: Vec<Entry>,
}

impl Snapshot {
	pub fn ordered(&self, fresh: &Snapshot, order: Vec<(bool, usize, usize)>) -> Result<Self> {
		let mut entries = Vec::with_capacity(self.entries.len() + fresh.entries.len());
		for (is_fresh, start, end) in order {
			let source = if is_fresh { fresh } else { self };
			let slice = source
				.entries
				.get(start..end)
				.ok_or_else(|| anyhow::anyhow!("invalid snapshot range {start}..{end}"))?;
			entries.extend_from_slice(slice);
		}
		Ok(Self { entries })
	}

	pub fn find(&self, path: &str) -> Option<u32> {
		self.entries
			.binary_search_by(|e| (*e.path).cmp(path))
			.ok()
			.map(|i| i as u32)
	}

	/// The role of a path in this snapshot, `Asset` if it does not exist.
	pub fn role(&self, path: &str) -> Role {
		self.find(path)
			.map_or(Role::Asset, |i| self.entries[i as usize].class.role)
	}
}

pub const BUILTINS: &[&str] = &[
	"assert",
	"async_hooks",
	"buffer",
	"child_process",
	"cluster",
	"constants",
	"crypto",
	"dgram",
	"diagnostics_channel",
	"dns",
	"events",
	"fs",
	"http",
	"http2",
	"https",
	"inspector",
	"module",
	"net",
	"os",
	"path",
	"perf_hooks",
	"process",
	"punycode",
	"querystring",
	"readline",
	"stream",
	"string_decoder",
	"timers",
	"tls",
	"trace_events",
	"tty",
	"url",
	"util",
	"v8",
	"vm",
	"wasi",
	"worker_threads",
	"zlib",
];

/// Whether a path inside the directory of a computed path has the path's static start and end.
fn matches_data_pattern(start: &str, end: &str, path: &str) -> bool {
	path.len() >= start.len() + end.len() && path.starts_with(start) && path.ends_with(end)
}

type TestFolders<'a> = Vec<(&'a str, Vec<u32>)>;
type Readers = (Vec<u32>, Vec<u32>);
type ComputedRead = (Box<str>, Box<str>, u32, u32);
type TraceStep = (u32, Option<u32>);

/// The test data folders of a snapshot, by folder name: the folders next to test files that
/// contain no module, each with the test files next to it.
fn test_data_folders(snap: &Snapshot) -> Vec<(&str, TestFolders<'_>)> {
	fn dir_of(p: &str) -> &str {
		p.rsplit_once('/').map_or("", |(d, _)| d)
	}
	let mut tests: HashMap<&str, Vec<u32>> = HashMap::new();
	for (f, e) in snap.entries.iter().enumerate() {
		if e.class.role.is_test() {
			tests.entry(dir_of(&e.path)).or_default().push(f as u32);
		}
	}
	// The folders next to test files, and whether they contain a module.
	let mut folders: HashMap<&str, bool> = HashMap::new();
	for e in &snap.entries {
		for (i, _) in e.path.match_indices('/') {
			let folder = &e.path[..i];
			if tests.contains_key(dir_of(folder)) {
				*folders.entry(folder).or_default() |= e.class.role.is_module();
			}
		}
	}
	let mut by_name: HashMap<&str, TestFolders<'_>> = HashMap::new();
	for (folder, has_module) in folders {
		if !has_module {
			let (dir, name) = folder.rsplit_once('/').unwrap_or(("", folder));
			by_name
				.entry(name)
				.or_default()
				.push((folder, tests[dir].clone()));
		}
	}
	let mut list: Vec<_> = by_name.into_iter().collect();
	list.sort_unstable_by(|a, b| a.0.cmp(b.0));
	list
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
	pub base: Vec<u32>,
	pub node_file: Vec<u32>,
	pub packages: HashMap<String, u32>,
	file_end: u32,
	reads: HashMap<Box<str>, Readers>,
	data_dirs: HashMap<Box<str>, Vec<ComputedRead>>,
	pub globals: HashMap<String, u32>,
}

pub struct Graph {
	pub summary: Summary,
	worker: RefCell<Worker>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModuleChanges {
	pub base_seeds: Vec<u32>,
	pub head_seeds: Vec<u32>,
	pub names: Vec<String>,
	pub loads_changed: bool,
}

impl Graph {
	pub fn build(snap: &Snapshot, config: &Config) -> Result<Self> {
		#[derive(Serialize)]
		struct Input<'a> {
			aliases: &'a [(String, String)],
			builtins: &'a [&'a str],
			entries: Vec<(&'a str, Option<&'a FileFacts>)>,
			implicit: Vec<String>,
			tests: Vec<(usize, Role)>,
			folders: Vec<(Vec<usize>, TestFolders<'a>)>,
		}
		let folders = test_data_folders(snap);
		let ids = name_ids(folders.iter().map(|(name, _)| *name))?;
		let folders = folders
			.into_iter()
			.zip(ids)
			.map(|((_, folders), id)| {
				let roots = snap
					.entries
					.iter()
					.enumerate()
					.filter_map(|(i, e)| {
						e.facts
							.as_ref()?
							.path_segments
							.binary_search(&id)
							.ok()
							.map(|_| i)
					})
					.collect();
				(roots, folders)
			})
			.collect();
		let input = Input {
			aliases: config.aliases(),
			builtins: BUILTINS,
			entries: snap
				.entries
				.iter()
				.map(|e| (e.path.as_ref(), e.facts.as_deref()))
				.collect(),
			implicit: name_ids(
				IMPLICIT_METHODS
					.iter()
					.copied()
					.chain(config.settings.implicit_methods.iter().map(String::as_str)),
			)?
			.into_iter()
			.map(|id| id.to_string())
			.collect(),
			tests: snap
				.entries
				.iter()
				.enumerate()
				.filter_map(|(i, e)| e.class.role.is_test().then_some((i, e.class.role)))
				.collect(),
			folders,
		};
		let mut worker = Worker::start(
			include_str!("../graph.ts"),
			&[("RIPPLE_RESOLVER", include_str!("../packageImpact.ts"))],
		)?;
		let summary: Summary = worker.request(input)?;
		Ok(Self {
			summary,
			worker: RefCell::new(worker),
		})
	}

	pub fn dependent_files(&self, seeds: &[u32]) -> Result<Vec<bool>> {
		self.worker
			.borrow_mut()
			.request(json!({"kind":"dependents","seeds":seeds}))
	}

	pub fn dependent_tests(&self, seeds: &[u32]) -> Result<Vec<usize>> {
		self.worker
			.borrow_mut()
			.request(json!({"kind":"tests","seeds":seeds}))
	}

	pub fn reaches_from(&self, roots: &[u32], names: &[u64], seeds: &[u32]) -> Result<bool> {
		let names: Vec<_> = names.iter().map(u64::to_string).collect();
		self.worker.borrow_mut().request(json!({
			"kind": "harness", "roots": roots, "names": names, "seeds": seeds
		}))
	}

	pub fn path_from(&self, roots: &[u32], seeds: &[u32]) -> Result<Option<Vec<TraceStep>>> {
		self.worker
			.borrow_mut()
			.request(json!({"kind":"path","roots":roots,"seeds":seeds}))
	}

	pub fn changes(
		&self,
		file: usize,
		head: &FileFacts,
		previous: &Graph,
		index: usize,
		base: &FileFacts,
		explain: bool,
	) -> Result<ModuleChanges> {
		#[derive(Serialize)]
		struct Revision<'a> {
			decls: Vec<(&'a str, String)>,
			order: Vec<(String, u32)>,
		}
		fn revision(facts: &FileFacts) -> Revision<'_> {
			Revision {
				decls: facts
					.decls
					.iter()
					.map(|d| (d.key.as_str(), d.hash.to_string()))
					.collect(),
				order: facts
					.order
					.iter()
					.map(|(id, d)| (id.to_string(), *d))
					.collect(),
			}
		}
		let effects: Vec<(bool, String)> = previous
			.worker
			.borrow_mut()
			.request(json!({"kind":"effects","file":index}))?;
		self.worker.borrow_mut().request(json!({
			"kind":"changes","explain":explain,"file":file,"base":revision(base),"head":revision(head),"effects":effects
		}))
	}

	pub fn importing_files(&self, seeds: &[u32], runtime: bool) -> Result<Vec<bool>> {
		self.worker
			.borrow_mut()
			.request(json!({"kind":"imports","seeds":seeds,"runtime":runtime}))
	}

	pub fn stats(&self, analyze_ms: u128, link_ms: u128) -> Result<String> {
		self.worker.borrow_mut().request(json!({
			"kind": "stats", "analyzeMs": analyze_ms, "linkMs": link_ms, "threads": rayon::current_num_threads()
		}))
	}

	pub fn replay_work(
		&self,
		head: &Snapshot,
		sel: &crate::engine::Selection,
		hubs: bool,
	) -> Result<serde_json::Value> {
		let tests: Vec<_> = head
			.entries
			.iter()
			.enumerate()
			.filter(|(_, e)| e.class.role.is_test())
			.map(|(i, e)| {
				let count = (e.class.role == Role::UnitTest)
					.then(|| e.facts.as_ref().map_or(0, |f| f.tests));
				(
					i,
					count,
					sel.file_all.contains(&e.path),
					sel.file_runtime.contains(&e.path),
					sel.decl.contains(&e.path),
				)
			})
			.collect();
		let mut seeds = Vec::new();
		if hubs && sel.run_all.is_none() {
			for &seed in &sel.head_seeds[..sel.head_file_seeds] {
				let f = self.summary.node_file[seed as usize] as usize;
				if let Some(entry) = head.entries.get(f) {
					let local = (seed - self.summary.base[f]) as usize;
					let key = entry
						.facts
						.as_ref()
						.map_or("<asset>", |facts| facts.decls[local].key.as_str());
					seeds.push((seed, key));
				}
			}
		}
		self.worker
			.borrow_mut()
			.request(json!({"kind":"replay", "tests": tests, "seeds": seeds}))
	}

	pub fn diagnostics(&self, changes: Vec<serde_json::Value>) -> Result<String> {
		self.worker
			.borrow_mut()
			.request(json!({"kind": "diagnostics", "changes": changes}))
	}

	/// The nodes of a snapshot entry.
	pub fn file_nodes(&self, f: usize) -> Range<u32> {
		let end = self
			.summary
			.base
			.get(f + 1)
			.copied()
			.unwrap_or(self.summary.file_end);
		self.summary.base[f]..end
	}

	pub fn explain(
		&self,
		snap: &Snapshot,
		test: &str,
		run_all: Option<&str>,
		selected: bool,
		path: &[TraceStep],
		reads: &[&str],
	) -> Result<String> {
		let mut keys = HashMap::new();
		for node in path
			.iter()
			.flat_map(|&(v, opener)| std::iter::once(v).chain(opener))
		{
			let f = self.summary.node_file[node as usize] as usize;
			if let Some(facts) = snap.entries.get(f).and_then(|e| e.facts.as_ref()) {
				keys.insert(
					node,
					&facts.decls[(node - self.summary.base[f]) as usize].key,
				);
			}
		}
		let report: Result<String, String> = self.worker.borrow_mut().request(json!({
			"kind": "why", "test": test, "runAll": run_all, "selected": selected,
			"path": path, "keys": keys, "reads": reads
		}))?;
		report.map_err(anyhow::Error::msg)
	}

	/// Nodes and files that read `path` or a directory containing it, including, for a data file
	/// (not a module), the directories that computed paths read.
	pub fn readers(&self, path: &str, data: bool) -> (Vec<u32>, Vec<u32>) {
		let (mut nodes, mut files) = match self.summary.reads.get(path) {
			Some((n, f)) => (n.clone(), f.clone()),
			None => (Vec::new(), Vec::new()),
		};
		for (i, _) in path.match_indices('/') {
			let dir = &path[..i];
			if let Some((n, f)) = self.summary.reads.get(dir) {
				nodes.extend_from_slice(n);
				files.extend_from_slice(f);
			}
			let computed = self
				.summary
				.data_dirs
				.get(dir)
				.filter(|_| data)
				.into_iter()
				.flatten();
			for (start, end, n, f) in computed {
				if matches_data_pattern(start, end, &path[i + 1..]) {
					nodes.push(*n);
					files.push(*f);
				}
			}
		}
		(nodes, files)
	}
}
