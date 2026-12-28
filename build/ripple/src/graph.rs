/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! The impact graph. Every runtime declaration of every module is a node; node 0 of a module is
//! its initializer. Edges point from a node to what it depends on: the declarations it references
//! (resolved through re-export chains), and for initializers, the modules they load.

use std::cell::RefCell;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::ops::Range;
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::Arc;

use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::analyze::{FileFacts, IMPLICIT_METHODS, name_id};
use crate::config::{Config, Role};

#[derive(Clone)]
pub struct Entry {
	pub path: Arc<str>,
	pub oid: Arc<str>,
	pub role: Role,
	pub facts: Option<Arc<FileFacts>>,
}

/// The files of one commit, sorted by path.
#[derive(Clone, Default)]
pub struct Snapshot {
	pub entries: Vec<Entry>,
}

impl Snapshot {
	pub fn find(&self, path: &str) -> Option<u32> {
		self.entries
			.binary_search_by(|e| (*e.path).cmp(path))
			.ok()
			.map(|i| i as u32)
	}

	/// The role of a path in this snapshot, `Asset` if it does not exist.
	pub fn role(&self, path: &str) -> Role {
		self.find(path)
			.map_or(Role::Asset, |i| self.entries[i as usize].role)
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
		if e.role.is_test() {
			tests.entry(dir_of(&e.path)).or_default().push(f as u32);
		}
	}
	// The folders next to test files, and whether they contain a module.
	let mut folders: HashMap<&str, bool> = HashMap::new();
	for e in &snap.entries {
		for (i, _) in e.path.match_indices('/') {
			let folder = &e.path[..i];
			if tests.contains_key(dir_of(folder)) {
				*folders.entry(folder).or_default() |= e.role.is_module();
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
	surfaces: HashMap<u32, u32>,
	file_end: u32,
	reads: HashMap<Box<str>, Readers>,
	data_dirs: HashMap<Box<str>, Vec<ComputedRead>>,
	pub globals: HashMap<String, u32>,
	pub loads: Vec<Box<[u32]>>,
	pub effectful: Vec<bool>,
	pub edges: usize,
	pub unresolved: u32,
}

struct Worker {
	child: Child,
	stdout: BufReader<ChildStdout>,
}

impl Worker {
	fn request<T: serde::de::DeserializeOwned>(&mut self, input: impl Serialize) -> Result<T> {
		let stdin = self.child.stdin.as_mut().context("missing graph stdin")?;
		let mut bytes = serde_json::to_vec(&input)?;
		bytes.push(b'\n');
		stdin.write_all(&bytes)?;
		drop(bytes);
		let mut line = String::new();
		ensure!(
			self.stdout.read_line(&mut line)? > 0,
			"Bun graph worker closed unexpectedly"
		);
		Ok(serde_json::from_str(&line)?)
	}
}

impl Drop for Worker {
	fn drop(&mut self) {
		let _ = self.child.kill();
		let _ = self.child.wait();
	}
}

pub struct Graph {
	pub summary: Summary,
	worker: RefCell<Worker>,
}

impl Graph {
	pub fn build(snap: &Snapshot, config: &Config) -> Result<Self> {
		#[derive(Serialize)]
		struct Input<'a> {
			aliases: &'a [(String, String)],
			builtins: &'a [&'a str],
			entries: Vec<(&'a str, Option<&'a FileFacts>)>,
			implicit: Vec<String>,
			tests: Vec<usize>,
			folders: Vec<(Vec<usize>, TestFolders<'a>)>,
		}
		let folders = test_data_folders(snap)
			.into_iter()
			.map(|(name, folders)| {
				let id = name_id(name);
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
			implicit: IMPLICIT_METHODS
				.iter()
				.copied()
				.chain(config.implicit_methods.iter().map(String::as_str))
				.map(|m| name_id(m).to_string())
				.collect(),
			tests: snap
				.entries
				.iter()
				.enumerate()
				.filter_map(|(i, e)| e.role.is_test().then_some(i))
				.collect(),
			folders,
		};
		let mut child = Command::new("bun")
			.arg("--no-env-file")
			.arg(if cfg!(windows) {
				"--config=NUL"
			} else {
				"--config=/dev/null"
			})
			.args(["-e", include_str!("../graph.ts")])
			.env("RIPPLE_RESOLVER", include_str!("../packageImpact.ts"))
			.stdin(Stdio::piped())
			.stdout(Stdio::piped())
			.spawn()
			.context("cannot start Bun graph worker")?;
		let stdout = BufReader::new(child.stdout.take().context("missing graph stdout")?);
		let mut worker = Worker { child, stdout };
		let summary: Summary = worker.request(input)?;
		if std::env::var_os("RIPPLE_DEBUG").is_some() {
			let mut list: Vec<_> = summary.reads.iter().collect();
			list.sort_by_key(|(d, _)| (d.matches('/').count(), d.len()));
			for (d, (_, files)) in list.iter().take(40) {
				let names: Vec<&str> = files
					.iter()
					.take(3)
					.map(|&f| &*snap.entries[f as usize].path)
					.collect();
				eprintln!(
					"read by path: {d} <- {} refs, e.g. {}",
					files.len(),
					names.join(", ")
				);
			}
		}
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

	pub fn effect_sequence(&self, file: usize) -> Result<Vec<(bool, String)>> {
		self.worker
			.borrow_mut()
			.request(json!({"kind":"effects","file":file}))
	}

	pub fn importing_files(&self, seeds: &[u32], runtime: bool) -> Result<Vec<bool>> {
		self.worker
			.borrow_mut()
			.request(json!({"kind":"imports","seeds":seeds,"runtime":runtime}))
	}

	pub fn node_count(&self) -> usize {
		self.summary.node_file.len()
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

	/// A readable name of a node: the path and key of a declaration, the path of a file that is
	/// not analyzed or of a module that code references as a whole, a package or a global.
	pub fn label(&self, snap: &Snapshot, v: u32) -> String {
		let named = |nodes: &HashMap<String, u32>| {
			nodes
				.iter()
				.find(|&(_, &n)| n == v)
				.map(|(name, _)| name.clone())
		};
		let f = self.summary.node_file[v as usize];
		if let Some(entry) = snap.entries.get(f as usize) {
			return match &entry.facts {
				Some(facts) => format!(
					"{} :: {}",
					entry.path,
					facts.decls[(v - self.summary.base[f as usize]) as usize].key
				),
				None => entry.path.to_string(),
			};
		}
		if let Some(&m) = self.summary.surfaces.get(&v) {
			format!("{} (whole module)", snap.entries[m as usize].path)
		} else if let Some(name) = named(&self.summary.packages) {
			format!("package {name}")
		} else if let Some(name) = named(&self.summary.globals) {
			format!("global {name}")
		} else {
			format!("node {v}")
		}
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
