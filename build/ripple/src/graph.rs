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

type TraceStep = (u32, Option<u32>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
	pub base: Vec<u32>,
	pub node_file: Vec<u32>,
	pub packages: HashMap<String, u32>,
	file_end: u32,
	pub globals: HashMap<String, u32>,
}

pub struct Graph {
	pub summary: Summary,
	worker: RefCell<Worker>,
}

#[derive(Deserialize, Serialize)]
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
		}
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
		};
		let mut worker = Worker::start(
			include_str!("../graph.ts"),
			&[("RIPPLE_RESOLVER", include_str!("../packageImpact.ts"))],
		)?;
		let names: Vec<String> = worker.request(input)?;
		let roots: Vec<Vec<usize>> = name_ids(names.iter().map(String::as_str))?
			.into_iter()
			.map(|id| {
				snap.entries
					.iter()
					.enumerate()
					.filter_map(|(i, entry)| {
						entry
							.facts
							.as_ref()?
							.path_segments
							.binary_search(&id)
							.ok()
							.map(|_| i)
					})
					.collect()
			})
			.collect();
		let summary: Summary = worker.request(roots)?;
		Ok(Self {
			summary,
			worker: RefCell::new(worker),
		})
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

	pub fn query<T: serde::de::DeserializeOwned>(&self, request: serde_json::Value) -> Result<T> {
		self.worker.borrow_mut().request(request)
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
					sel.file_all.contains(e.path.as_ref()),
					sel.file_runtime.contains(e.path.as_ref()),
					sel.decl.contains(e.path.as_ref()),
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
		reads: &[(&str, bool)],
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
}
