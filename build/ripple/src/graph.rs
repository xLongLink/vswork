/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! The impact graph. Every runtime declaration of every module is a node; node 0 of a module is
//! its initializer. Edges point from a node to what it depends on: the declarations it references
//! (resolved through re-export chains), and for initializers, the modules they load.

use std::cell::RefCell;
use std::ops::Range;
use std::rc::Rc;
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
	pub slot: Option<usize>,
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
	pub id: usize,
	pub base: Vec<u32>,
	file_end: u32,
	pub counts: Vec<u32>,
	#[cfg(test)]
	pub packages: std::collections::HashMap<String, u32>,
}

pub struct Store {
	worker: Rc<RefCell<Worker>>,
	pub len: usize,
}

impl Store {
	pub fn new() -> Result<Self> {
		let worker = Worker::start(
			include_str!("../graph.ts"),
			&[("RIPPLE_RESOLVER", include_str!("../packageImpact.ts"))],
		)?;
		Ok(Self {
			worker: Rc::new(RefCell::new(worker)),
			len: 0,
		})
	}

	pub fn append(&mut self, facts: &[FileFacts]) -> Result<()> {
		for store in facts.chunks(256) {
			let len: usize = self.worker.borrow_mut().request(("store", store))?;
			anyhow::ensure!(len == self.len + store.len(), "incomplete fact batch");
			self.len = len;
		}
		Ok(())
	}

	pub fn build(&self, snap: &Snapshot, config: &Config) -> Result<Graph> {
		#[derive(Serialize)]
		struct Input<'a> {
			aliases: &'a [(String, String)],
			builtins: &'a [&'a str],
			entries: Vec<(&'a str, Option<usize>)>,
			implicit: Vec<String>,
			tests: Vec<(usize, Role)>,
		}
		let input = Input {
			aliases: config.aliases(),
			builtins: BUILTINS,
			entries: snap
				.entries
				.iter()
				.map(|e| (e.path.as_ref(), e.slot))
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
		let summary = self.worker.borrow_mut().request(("build", input))?;
		Ok(Graph {
			summary,
			worker: self.worker.clone(),
		})
	}
}

pub struct Graph {
	pub summary: Summary,
	worker: Rc<RefCell<Worker>>,
}

impl Drop for Graph {
	fn drop(&mut self) {
		let _ = self
			.worker
			.borrow_mut()
			.request::<()>(("release", self.summary.id));
	}
}

impl Graph {
	pub fn query<T: serde::de::DeserializeOwned>(&self, query: serde_json::Value) -> Result<T> {
		self.worker
			.borrow_mut()
			.request(("query", self.summary.id, query))
	}

	pub fn path_from(&self, roots: &[u32], seeds: &[u32]) -> Result<Option<Vec<TraceStep>>> {
		self.query(json!({"kind":"path","roots":roots,"seeds":seeds}))
	}

	pub fn stats(&self, analyze_ms: u128, link_ms: u128) -> Result<String> {
		self.query(json!({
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
			.zip(&self.summary.counts)
			.map(|((i, e), &tests)| {
				let count = (e.class.role == Role::UnitTest).then_some(tests);
				(
					i,
					count,
					sel.file_all.contains(e.path.as_ref()),
					sel.file_runtime.contains(e.path.as_ref()),
					sel.decl.contains(e.path.as_ref()),
				)
			})
			.collect();
		let seeds = if hubs && sel.run_all.is_none() {
			&sel.head_seeds[..sel.head_file_seeds]
		} else {
			&[]
		};
		self.query(json!({"kind":"replay","tests":tests,"seeds":seeds}))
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
		test: &str,
		run_all: Option<&str>,
		selected: bool,
		path: &[TraceStep],
		reads: &[(&str, bool)],
	) -> Result<String> {
		let report: Result<String, String> = self.query(json!({
			"kind": "why", "test": test, "runAll": run_all, "selected": selected,
			"path": path, "reads": reads
		}))?;
		report.map_err(anyhow::Error::msg)
	}
}
