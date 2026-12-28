/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! Snapshots at arbitrary commits, change detection between two snapshots, and test selection.

use std::collections::HashSet;

use anyhow::Result;
use rayon::prelude::*;
use serde::Deserialize;
use serde_json::json;

use crate::analyze::{FileFacts, ParsedModule, analyze};
use crate::config::Config;
use crate::deps::{DepImpact, PackageFiles, RunnerRoot, RunnerSnapshot};
use crate::git::{Change, Snapshots};
use crate::graph::{Entry, Graph, Snapshot, Store};

/// Reads text blobs of a repository by object id.
pub type ReadBlob<'r> = dyn FnMut(&str) -> Result<String> + 'r;

// Avoid staging large modules or common unsupported constructs.
// The plugin makes the final decision from the syntax tree.
fn declaration_source<'a>(path: &str, bytes: &'a [u8]) -> Option<&'a str> {
	if !(path.ends_with(".ts") || path.ends_with(".tsx"))
		|| path.ends_with(".d.ts")
		|| bytes.len() > 65536
	{
		return None;
	}
	let text = std::str::from_utf8(bytes).ok()?;
	let body = text
		.trim_start()
		.strip_prefix("/*")
		.and_then(|s| s.split_once("*/"))
		.map_or(text, |(_, s)| s);
	if !body.contains('(')
		|| (body.len() <= 2048
			&& !["import(", "`", "namespace "]
				.iter()
				.any(|word| body.contains(word)))
		|| ((body.contains("interface ") || body.contains("type "))
			&& !["class ", "function ", "const ", "let ", "var "]
				.iter()
				.any(|word| body.contains(word)))
	{
		Some(text)
	} else {
		None
	}
}

enum AnalysisJob {
	Source(usize, Vec<u8>),
	Modules(Vec<(usize, String)>),
}

fn analyze_modules(
	config: &Config,
	modules: &[&mut Entry],
	missing: Vec<usize>,
	snapshots: &mut Snapshots,
) -> Result<Vec<FileFacts>> {
	let mut missing = missing.into_iter();
	let mut pending = Vec::new();
	// Feed bounded Bun batches through the same queue as individual native parses.
	let jobs = std::iter::from_fn(|| {
		for i in missing.by_ref() {
			let bytes = match snapshots.next_blob() {
				Ok(bytes) => bytes,
				Err(error) => {
					missing = Vec::new().into_iter();
					pending.clear();
					return Some(Err(error));
				}
			};
			match declaration_source(&modules[i].path, &bytes) {
				Some(text) => pending.push((i, text.to_owned())),
				None => return Some(Ok(AnalysisJob::Source(i, bytes))),
			}
			if pending.len() == 256 {
				break;
			}
		}
		(!pending.is_empty()).then(|| Ok(AnalysisJob::Modules(std::mem::take(&mut pending))))
	});
	let mut results = jobs
		.par_bridge()
		.try_fold(Vec::new, |mut results, job| -> Result<_> {
			match job? {
				AnalysisJob::Source(i, bytes) => {
					results.push((
						i,
						analyze(&modules[i].path, &String::from_utf8_lossy(&bytes), config)?,
					));
				}
				AnalysisJob::Modules(group) => {
					let inputs: Vec<_> = group
						.iter()
						.map(|(i, text)| (text, modules[*i].path.ends_with(".tsx")))
						.collect();
					let parsed: Vec<Option<ParsedModule>> =
						config.session()?.request(json!({"modules": inputs}))?;
					anyhow::ensure!(parsed.len() == group.len(), "incomplete module analysis");
					for ((i, text), module) in group.into_iter().zip(parsed) {
						let path = &modules[i].path;
						let facts = match module {
							Some(module) => module.facts(path, &text)?,
							None => analyze(path, &text, config)?,
						};
						results.push((i, facts));
					}
				}
			}
			Ok(results)
		})
		.try_reduce(Vec::new, |mut left, right| {
			left.extend(right);
			Ok(left)
		})?;
	results.sort_unstable_by_key(|(i, _)| *i);
	Ok(results.into_iter().map(|(_, facts)| facts).collect())
}

#[derive(Deserialize)]
struct RunnerFacts {
	specs: Vec<String>,
	names: Vec<String>,
}

fn scan_runners(
	config: &Config,
	runners: &[(&str, String)],
	kind: &str,
) -> Result<Vec<RunnerFacts>> {
	let parsed: Vec<Option<RunnerFacts>> =
		config.session()?.request(json!({"runners": runners}))?;
	anyhow::ensure!(parsed.len() == runners.len(), "incomplete runner analysis");
	runners
		.iter()
		.zip(parsed)
		.map(|((path, source), result)| {
			if let Some(facts) = result {
				return Ok(facts);
			}
			let facts = analyze(path, source, config)?;
			if facts.error {
				anyhow::bail!("{path}: cannot find the {kind} it loads");
			}
			Ok(RunnerFacts {
				specs: facts
					.specs
					.into_iter()
					.filter(|s| !s.type_only && !s.root && s.data.is_none())
					.map(|s| s.specifier)
					.collect(),
				names: facts
					.decls
					.iter()
					.flat_map(|d| d.uses.iter().map(u64::to_string))
					.collect(),
			})
		})
		.collect()
}

/// Supply Bun with the manifest changes and runtime imports from the selected Git snapshot.
fn dependency_impact(
	config: &Config,
	read: &mut ReadBlob,
	head: &Snapshot,
	changes: &[Change],
	script_changes: &[&str],
) -> Result<DepImpact> {
	const LOCKFILE: &str = "package-lock.json";
	let manifests: Vec<&Change> = changes
		.iter()
		.filter(|c| c.path == "package.json" || c.path == LOCKFILE)
		.collect();
	let mut files = PackageFiles::default();
	for c in &manifests {
		let before = c.old.as_deref().map(&mut *read).transpose()?;
		let after = c.new.as_deref().map(&mut *read).transpose()?;
		if c.path == "package.json" {
			files.before = before;
			files.after = after;
		} else {
			files.lock_changed = true;
			files.lock_before = before;
			files.lock_after = after;
		}
	}
	if !manifests.is_empty()
		&& !files.lock_changed
		&& let Some(i) = head.find(LOCKFILE)
	{
		files.lock_after = Some(read(&head.entries[i as usize].oid)?);
	}
	let mut snapshot = RunnerSnapshot::default();
	for entry in &head.entries {
		let path = entry.path.as_ref();
		snapshot.paths.push(path);
		if !is_script(path) {
			continue;
		}
		if !entry.class.role.is_module() && !entry.class.excluded {
			snapshot.targets.push(path);
		}
		if let Some((group, scope)) = entry.class.trigger() {
			snapshot.roots.push(RunnerRoot {
				path: path.to_owned(),
				group: group.to_owned(),
				scope,
			});
		}
	}
	DepImpact::analyze(config, files, snapshot, script_changes, |paths| {
		let mut runners = Vec::new();
		for path in paths {
			let i = head
				.find(path)
				.ok_or_else(|| anyhow::anyhow!("unknown runner {path}"))?;
			runners.push((path.as_str(), read(&head.entries[i as usize].oid)?));
		}
		Ok(scan_runners(config, &runners, "files")?
			.into_iter()
			.map(|r| r.specs)
			.collect())
	})
}

/// Whether a file is a JavaScript or TypeScript script, as opposed to a declaration file or data.
fn is_script(path: &str) -> bool {
	[".js", ".mjs", ".cjs", ".ts", ".mts", ".cts"]
		.iter()
		.any(|x| path.ends_with(x))
		&& !path.ends_with(".d.ts")
}

#[derive(serde::Serialize)]
struct Harness {
	file: usize,
	runner: String,
	names: Vec<String>,
}

/// The modules that the test runners load into every test run, or that serve requests of the
/// tests: those that their code names by a path alias, such as `'vs/workbench/test/common/utils'`
/// or `` `${out}/vs/base/common/uri.js` ``. No test imports them.
fn harness_modules(config: &Config, snap: &Snapshot, read: &mut ReadBlob) -> Result<Vec<Harness>> {
	let mut runners = Vec::new();
	for e in snap.entries.iter().filter(|e| e.class.runner) {
		runners.push((e.path.as_ref(), read(&e.oid)?));
	}
	if runners.is_empty() {
		return Ok(Vec::new());
	}
	let facts = scan_runners(config, &runners, "modules")?;
	if config.aliases().is_empty() {
		return Ok(Vec::new());
	}
	let (scripts, sources): (Vec<_>, Vec<_>) = runners.into_iter().unzip();
	let paths = snap.entries.iter().map(|e| e.path.as_ref()).collect();
	let modules = crate::deps::harness_modules(config, paths, sources)?;
	modules
		.into_iter()
		.map(|module| {
			let file = module.file;
			let runner = scripts[module.runners[0]].to_owned();
			let names = module
				.runners
				.iter()
				.flat_map(|&i| facts[i].names.iter().cloned())
				.collect();
			Ok(Harness {
				file,
				runner,
				names,
			})
		})
		.collect()
}

pub struct Engine<'c> {
	pub snapshots: Snapshots,
	pub config: &'c Config,
	pub store: Store,
}

impl<'c> Engine<'c> {
	pub fn new(snapshots: Snapshots, config: &'c Config) -> Result<Self> {
		Ok(Self {
			snapshots,
			config,
			store: Store::new()?,
		})
	}

	pub fn snapshot(&mut self, rev: &str) -> Result<Snapshot> {
		let tree = self.snapshots.tree(rev)?;
		self.analyze_tree(tree)
	}

	pub fn analyze_tree(&mut self, tree: Vec<(String, String)>) -> Result<Snapshot> {
		let paths: Vec<_> = tree.iter().map(|(p, _)| p.as_str()).collect();
		let classes = self.config.classify(&paths)?;
		let entries = tree
			.into_iter()
			.zip(classes)
			.map(|((path, oid), class)| Entry {
				path: path.into(),
				oid: oid.into(),
				class,
				slot: None,
			})
			.collect();
		let mut snap = Snapshot { entries };
		self.fill(&mut snap)?;
		Ok(snap)
	}

	pub fn select(
		&mut self,
		base: &Snapshot,
		bg: &Graph,
		head: &Snapshot,
		hg: &Graph,
		changes: &[Change],
		explain: bool,
	) -> Result<Selection> {
		select(
			self.config,
			&mut |oid| self.snapshots.text(oid),
			(base, bg),
			(head, hg),
			changes,
			explain,
		)
	}

	pub fn analyzed(&self) -> usize {
		self.store.len
	}

	fn fill(&mut self, snap: &mut Snapshot) -> Result<()> {
		let modules: Vec<_> = snap
			.entries
			.iter_mut()
			.filter(|e| e.class.role.is_module())
			.collect();
		if modules.is_empty() {
			return Ok(());
		}
		let ids: Vec<_> = modules.iter().map(|e| e.oid.as_ref()).collect();
		let batch = self.snapshots.analysis(&ids)?;
		if !batch.missing.is_empty() {
			let facts = analyze_modules(self.config, &modules, batch.missing, &mut self.snapshots)?;
			self.store.append(&facts)?;
		}
		anyhow::ensure!(
			modules.len() == batch.indices.len(),
			"incomplete analysis batch"
		);
		for (entry, slot) in modules.into_iter().zip(batch.indices) {
			entry.slot = Some(slot);
		}
		Ok(())
	}
}

/// Test files selected for a change, at three levels of precision.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Selection {
	/// Every file importing a changed file, including type-only imports.
	pub file_all: HashSet<String>,
	/// Every file loading a changed file at runtime.
	pub file_runtime: HashSet<String>,
	/// Every file with a declaration that depends on a changed declaration.
	pub decl: HashSet<String>,
	pub changed_decls: usize,
	pub head_file_seeds: usize,
	/// Why every test must run, if a change reaches outside the module graph.
	pub run_all: Option<String>,
	/// Why every integration test must run, if a change reaches outside the module graph where
	/// only the integration tests depend on it (`runEveryIntegrationTest`). Every test runs anyway
	/// when `run_all` is set.
	pub run_all_integration: Option<String>,
	/// npm packages whose resolved version changed.
	pub packages: usize,
	/// The nodes that the change changed in the head and in the base graph, which the selected
	/// tests depend on: declarations, packages and injected globals.
	pub head_seeds: Vec<u32>,
	pub base_seeds: Vec<u32>,
}

fn select(
	config: &Config,
	read: &mut ReadBlob,
	(base, bg): (&Snapshot, &Graph),
	(head, hg): (&Snapshot, &Graph),
	changes: &[Change],
	explain: bool,
) -> Result<Selection> {
	#[derive(Deserialize)]
	enum Request {
		Dependencies(Vec<String>),
		Harness(bool, Vec<u32>),
		Done(Box<Selection>),
	}
	let mut files = Vec::with_capacity(changes.len());
	for change in changes {
		let path = change.path.as_str();
		let bi = base.find(path).map(|i| i as usize);
		let hi = head.find(path).map(|i| i as usize);
		let before = bi.map(|i| &base.entries[i]);
		let after = hi.map(|i| &head.entries[i]);
		let class = after.or(before).map(|e| &e.class);
		files.push(json!({
			"path": path,
			"all": class.and_then(|c| c.all.as_deref()),
			"integration": class.and_then(|c| c.integration.as_deref()),
			"base": bi, "head": hi
		}));
	}
	let mut request = json!({
		"kind": "select", "files": files, "explain": explain,
		"previous": bg.summary.id,
		"injectedGlobals": config.settings.injected_globals,
	});
	loop {
		let result = match hg.query::<Request>(request)? {
			Request::Dependencies(scripts) => {
				let scripts: Vec<_> = scripts.iter().map(String::as_str).collect();
				json!(dependency_impact(config, read, head, changes, &scripts)?)
			}
			Request::Harness(current, seeds) => {
				let (snap, graph) = if current { (head, hg) } else { (base, bg) };
				let modules = harness_modules(config, snap, read)?;
				graph.query(json!({"kind": "harness", "seeds": seeds, "modules": modules}))?
			}
			Request::Done(selection) => return Ok(*selection),
		};
		request = json!({"kind": "resume", "result": result});
	}
}

#[cfg(test)]
mod tests {
	use super::*;
	use crate::analyze::name_id;
	use crate::config::for_tests;

	fn dependent_tests(graph: &Graph, seed: u32) -> Vec<String> {
		#[derive(Deserialize)]
		struct Tests {
			decl: Vec<String>,
		}
		graph
			.query::<Tests>(json!({"kind": "selected", "seeds": [seed], "files": []}))
			.unwrap()
			.decl
	}

	fn snapshot(store: &mut Store, files: &[(&str, &str)]) -> Snapshot {
		snapshot_with(store, files, |_| {})
	}

	fn snapshot_with(
		store: &mut Store,
		files: &[(&str, &str)],
		mut edit: impl FnMut(&mut crate::analyze::FileFacts),
	) -> Snapshot {
		let mut facts = Vec::new();
		let config = for_tests();
		let classes = config
			.classify(&files.iter().map(|(p, _)| *p).collect::<Vec<_>>())
			.unwrap();
		let mut entries: Vec<Entry> = files
			.iter()
			.zip(classes)
			.map(|((path, content), class)| {
				let role = class.role;
				Entry {
					path: (*path).into(),
					oid: (*content).into(),
					class,
					slot: role.is_module().then(|| {
						let slot = store.len + facts.len();
						let mut module = analyze(path, content, config).unwrap();
						edit(&mut module);
						facts.push(module);
						slot
					}),
				}
			})
			.collect();
		store.append(&facts).unwrap();
		entries.sort_by(|a, b| a.path.cmp(&b.path));
		Snapshot { entries }
	}

	/// The selection for the change from `base` to `head`.
	fn selection(base: &[(&str, &str)], head: &[(&str, &str)]) -> Selection {
		let config = for_tests();
		let mut store = Store::new().unwrap();
		let (bs, hs) = (snapshot(&mut store, base), snapshot(&mut store, head));
		let (bg, hg) = (
			store.build(&bs, config).unwrap(),
			store.build(&hs, config).unwrap(),
		);
		let mut paths: Vec<&str> = bs
			.entries
			.iter()
			.chain(&hs.entries)
			.map(|e| &*e.path)
			.collect();
		paths.sort_unstable();
		paths.dedup();
		let oid = |s: &Snapshot, p: &str| s.find(p).map(|i| s.entries[i as usize].oid.to_string());
		let changes: Vec<Change> = paths
			.into_iter()
			.filter_map(|p| {
				let (old, new) = (oid(&bs, p), oid(&hs, p));
				(old != new).then(|| Change {
					path: p.to_owned(),
					old,
					new,
				})
			})
			.collect();
		let mut read = |content: &str| Ok(content.to_owned());
		select(config, &mut read, (&bs, &bg), (&hs, &hg), &changes, false).unwrap()
	}

	/// The test files selected for the change from `base` to `head`.
	fn selected(base: &[(&str, &str)], head: &[(&str, &str)]) -> Vec<String> {
		let mut tests: Vec<String> = selection(base, head)
			.decl
			.iter()
			.map(|p| p.to_string())
			.collect();
		tests.sort();
		tests
	}

	/// Files with owned contents as (path, content) references.
	fn refs<'a>(files: &'a [(&'a str, String)]) -> Vec<(&'a str, &'a str)> {
		files.iter().map(|(p, c)| (*p, c.as_str())).collect()
	}

	const TEST_A: (&str, &str) = (
		"src/app/test/a.test.ts",
		"import { a } from '../lib.js';\ntest('a', () => a);\n",
	);

	#[test]
	fn reordering_load_time_declarations_selects_their_users() {
		let base = [
			(
				"src/app/lib.ts",
				"let n = 0;\nexport const a = ++n;\nexport const b = ++n;\n",
			),
			TEST_A,
		];
		let head = [
			(
				"src/app/lib.ts",
				"let n = 0;\nexport const b = ++n;\nexport const a = ++n;\n",
			),
			TEST_A,
		];
		assert_eq!(selected(&base, &head), vec!["src/app/test/a.test.ts"]);
	}

	#[test]
	fn reordering_effectful_imports_selects_their_importers() {
		let x = (
			"src/app/x.ts",
			"globalThis.order = (globalThis.order ?? '') + 'x';\n",
		);
		let y = (
			"src/app/y.ts",
			"globalThis.order = (globalThis.order ?? '') + 'y';\n",
		);
		let base = [
			(
				"src/app/lib.ts",
				"import './x.js';\nimport './y.js';\nexport const a = 1;\n",
			),
			x,
			y,
			TEST_A,
		];
		let head = [
			(
				"src/app/lib.ts",
				"import './y.js';\nimport './x.js';\nexport const a = 1;\n",
			),
			x,
			y,
			TEST_A,
		];
		assert_eq!(selected(&base, &head), vec!["src/app/test/a.test.ts"]);
	}

	fn bump(files: &[(&str, &str)], package: &str) -> Selection {
		let manifest = serde_json::json!({"dependencies": {package: "2"}}).to_string();
		let mut head = files.to_vec();
		head.push(("package.json", &manifest));
		selection(files, &head)
	}

	#[test]
	fn packages_of_the_files_every_test_depends_on_run_everything() {
		let files = [
			(
				"test/runner.js",
				"const server = require('server');\nconst { x } = require('@scope/tool/sub');\nrequire('./local.js');\nrequire('fs');\nimport('dynamic');\n",
			),
			("test/types.ts", "import type { T } from 'types-only';\n"),
			("test/README.md", "require('docs')\n"),
			("src/lib/a.ts", "import 'not-a-runner';\n"),
		];
		for name in ["@scope/tool", "dynamic", "server"] {
			assert_eq!(
				bump(&files, name).run_all,
				Some(format!("test runner package '{name}' (test/runner.js)"))
			);
		}
		for name in [
			"fs",
			"docs",
			"types-only",
			"not-a-runner",
			"@scope/tool/sub",
		] {
			let plan = bump(&files, name);
			assert_eq!((plan.run_all, plan.run_all_integration), (None, None));
		}
	}

	#[test]
	fn scripts_that_run_everything_scripts_load_run_everything() {
		// `test/**` runs everything; test/runner.js loads tools/version.js, which loads
		// tools/deep.js and the npm package semver.
		let files = [
			(
				"test/runner.js",
				"const { version } = require('../tools/version.js');\nrequire('../src/lib/a.js');\n",
			),
			(
				"tools/version.js",
				"const semver = require('semver');\nexports.version = require('./deep.js').v;\n",
			),
			("tools/deep.js", "require('./version.js'); exports.v = 1;\n"),
			("tools/other.js", "exports.o = 1;\n"),
			("src/lib/a.ts", "export const a = 1;\n"),
			TEST_A,
		];
		let case = |path: &str| -> Option<String> {
			let head: Vec<(&str, String)> = files
				.iter()
				.map(|&(p, c)| {
					(
						p,
						if p == path {
							format!("{c}// changed\n")
						} else {
							c.to_owned()
						},
					)
				})
				.collect();
			selection(&files, &refs(&head)).run_all
		};
		assert_eq!(
			(
				case("tools/version.js"),
				case("tools/deep.js"),
				case("tools/other.js"),
				bump(&files, "semver").run_all,
			),
			(
				Some("test runner (test/runner.js loads tools/version.js)".to_owned()),
				Some("test runner (tools/version.js loads tools/deep.js)".to_owned()),
				None,
				Some("test runner package 'semver' (tools/version.js)".to_owned()),
			)
		);
	}

	#[test]
	fn integration_test_launchers_run_every_integration_test() {
		// `scripts/integration.*` runs every integration test: scripts/integration.ts loads
		// tools/launch.js, which loads the npm package launcher, and tools/shared.js, which
		// test/runner.js loads too, so that changing it runs every test. test/runner.js also loads
		// scripts/integration.cjs, which runs every test although the group lists it.
		let files = [
			(
				"scripts/integration.ts",
				"import { launch } from '../tools/launch.js';\nimport '../tools/shared.js';\nlaunch();\n",
			),
			("scripts/integration.cjs", "exports.i = 1;\n"),
			(
				"tools/launch.js",
				"const launcher = require('launcher');\nexports.launch = launcher;\n",
			),
			("tools/shared.js", "exports.s = 1;\n"),
			(
				"test/runner.js",
				"require('../tools/shared.js');\nrequire('../scripts/integration.cjs');\n",
			),
			(
				"src/app/a.integrationTest.ts",
				"import { a } from './lib.js';\ntest('a', () => a);\n",
			),
			("src/app/lib.ts", "export const a = 1;\n"),
			TEST_A,
		];
		let case = |path: &str| -> (Option<String>, Option<String>, Vec<String>) {
			let head: Vec<(&str, String)> = files
				.iter()
				.map(|&(p, c)| {
					(
						p,
						if p == path {
							format!("{c}// changed\n")
						} else {
							c.to_owned()
						},
					)
				})
				.collect();
			let sel = selection(&files, &refs(&head));
			let mut tests: Vec<String> = sel.decl.iter().map(|p| p.to_string()).collect();
			tests.sort();
			(sel.run_all, sel.run_all_integration, tests)
		};
		let launcher = bump(&files, "launcher");
		assert!(launcher.run_all.is_none());
		assert_eq!(
			(
				case("scripts/integration.ts"),
				case("tools/launch.js"),
				case("tools/shared.js").0,
				case("scripts/integration.cjs").0,
				launcher.run_all_integration,
			),
			(
				(
					None,
					Some("integration test runner (scripts/integration.ts)".to_owned()),
					vec![]
				),
				(
					None,
					Some(
						"integration test runner (scripts/integration.ts loads tools/launch.js)"
							.to_owned()
					),
					vec![]
				),
				Some("test runner (test/runner.js loads tools/shared.js)".to_owned()),
				Some("test runner (test/runner.js loads scripts/integration.cjs)".to_owned()),
				Some("integration test runner package 'launcher' (tools/launch.js)".to_owned()),
			)
		);
	}

	#[test]
	fn loading_npm_packages_counts_as_an_effect() {
		let setup = ("src/app/setup.ts", "import 'polyfill';\n");
		let case = |before: &str, after: &str| -> Vec<String> {
			let lib = |imports: &str| format!("{imports}export const a = 1;\n");
			let (before, after) = (lib(before), lib(after));
			selected(
				&[("src/app/lib.ts", &before), setup, TEST_A],
				&[("src/app/lib.ts", &after), setup, TEST_A],
			)
		};
		let a = || vec!["src/app/test/a.test.ts".to_owned()];
		assert_eq!(
			(
				case("", "import 'polyfill';\n"),
				case("import 'polyfill';\n", ""),
				case("import 'a';\nimport 'b';\n", "import 'b';\nimport 'a';\n"),
				// A module that loads a package.
				case("", "import './setup.js';\n"),
				case("import 'polyfill';\n", "import 'polyfill';\n// comment\n"),
			),
			(a(), a(), a(), a(), vec![])
		);
	}

	#[test]
	fn changes_in_the_evaluation_order_of_effects_select_the_importers() {
		let effect =
			|name: &str| format!("globalThis.order = (globalThis.order ?? '') + '{name}';\n");
		let (first, target) = (effect("first"), effect("target"));
		let case = |before: &str, after: &str| -> Vec<String> {
			let lib = |imports: &str| format!("{imports}export const a = 1;\n");
			let (before, after) = (lib(before), lib(after));
			let files = |lib: &str| -> Vec<(&str, String)> {
				vec![
					("src/app/lib.ts", lib.to_owned()),
					("src/app/first.ts", first.clone()),
					("src/app/target.ts", target.clone()),
					(
						"src/app/parent.ts",
						"import './target.js';\nexport const p = 1;\n".to_owned(),
					),
					("src/app/pure.ts", "export const q = 1;\n".to_owned()),
					(TEST_A.0, TEST_A.1.to_owned()),
				]
			};
			let (b, h) = (files(&before), files(&after));
			selected(&refs(&b), &refs(&h))
		};
		let a = || vec!["src/app/test/a.test.ts".to_owned()];
		let (both, direct) = (
			"import './first.js';\nimport './parent.js';\n",
			"import './target.js';\nimport './first.js';\nimport './parent.js';\n",
		);
		assert_eq!(
			(
				// Loading target.ts directly runs it before first.ts, not after it through parent.ts.
				case(both, direct),
				case(direct, both),
				// Modules and packages run in one order.
				case(
					"import './first.js';\nimport 'polyfill';\n",
					"import 'polyfill';\nimport './first.js';\n"
				),
				// Subpaths of a package are different modules.
				case("import 'pkg/one';\n", "import 'pkg/two';\n"),
				// What runs does not change: a module without effects, or one that already ran.
				case(
					"import './first.js';\n",
					"import './first.js';\nimport './pure.js';\n"
				),
				case(
					"import './parent.js';\n",
					"import './parent.js';\nimport './target.js';\n"
				),
			),
			(a(), a(), a(), a(), vec![], vec![])
		);
	}

	#[test]
	fn loading_a_module_that_writes_to_built_in_globals_selects_the_importers() {
		// lib.ts starts loading patch.ts, which changes what the tests that load lib.ts run with.
		let case = |patch: &str| -> Vec<String> {
			let lib = |imports: &str| format!("{imports}export const a = 1;\n");
			let (before, after) = (lib(""), lib("import './patch.js';\n"));
			let patch = ("src/app/patch.ts", patch);
			selected(
				&[("src/app/lib.ts", &before), patch, TEST_A],
				&[("src/app/lib.ts", &after), patch, TEST_A],
			)
		};
		let a = || vec!["src/app/test/a.test.ts".to_owned()];
		assert_eq!(
			(
				case("Error.stackTraceLimit = 0;\n"),
				case("console.log = () => { };\n"),
				case("Error.stackTraceLimit++;\n"),
				case("(Array.prototype as any).last = function () { return this.at(-1); };\n"),
				case("Object.defineProperty(Error, 'stackTraceLimit', { value: 0 });\n"),
				case("function quiet() { console['warn'] = () => { }; }\nquiet();\n"),
				// Calling their methods changes nothing.
				case("console.log(Object.keys({ a: 1 }));\n"),
			),
			(a(), a(), a(), a(), a(), a(), vec![])
		);
	}

	#[test]
	fn whole_module_references_reach_re_exported_declarations() {
		let case = |barrel: &str, test: &str| -> Vec<String> {
			let files = |value: &str| -> Vec<(&str, String)> {
				vec![
					(
						"src/app/impl.ts",
						format!("export const value = {value};\nexport const other = 1;\n"),
					),
					("src/app/barrel.ts", barrel.to_owned()),
					(
						"src/app/outer.ts",
						"export * as inner from './barrel.js';\n".to_owned(),
					),
					("src/app/test/a.test.ts", test.to_owned()),
				]
			};
			let (b, h) = (files("1"), files("2"));
			selected(&refs(&b), &refs(&h))
		};
		let named = "export { value, other } from './impl.js';\n";
		let star = "export * from './impl.js';\n";
		let dynamic = "test('a', async () => (await import('../barrel.js')).value);\n";
		let a = || vec!["src/app/test/a.test.ts".to_owned()];
		assert_eq!(
			(
				case(named, dynamic),
				case(star, dynamic),
				case(
					named,
					"import * as ns from '../barrel.js';\ntest('a', () => Object.keys(ns));\n"
				),
				case(
					star,
					"import { inner } from '../outer.js';\ntest('a', () => inner);\n"
				),
				// A named import through a barrel still depends on that name only.
				case(
					star,
					"import { other } from '../barrel.js';\ntest('a', () => other);\n"
				),
			),
			(a(), a(), a(), a(), vec![])
		);
	}

	#[test]
	fn a_module_that_does_not_parse_runs_everything() {
		let lib = |value: &str| ("src/app/lib.ts", format!("export const a = {value};\n"));
		let broken = ("src/app/broken.ts", "export const = {;\n");
		let (before, after) = (lib("1"), lib("2"));
		let sel = selection(
			&[(before.0, &before.1), broken, TEST_A],
			&[(after.0, &after.1), broken, TEST_A],
		);
		assert_eq!(
			sel.run_all.as_deref(),
			Some("parse error (src/app/broken.ts)")
		);
	}

	#[test]
	fn changes_that_reach_what_the_test_runners_use_run_everything() {
		// The runner loads lib/harness.ts into every run and calls assertClean, and serves
		// requests with lib/server.ts.
		let files = [
			(
				"test/runner.js",
				"const { assertClean } = await loadFn('lib/harness');\nconst { Server } = await import(`${out}/lib/server.js`);\nnew Server().serve();\nawait loadFn('lib/setup');\n// Not loaded: lib/test/a.test.js and lib/missing.js.\n",
			),
			(
				"test/second.js",
				"const { reset } = await loadFn('lib/harness.js'); reset();\n",
			),
			// Loaded for its load-time effects only.
			("src/lib/setup.ts", "globalThis.y = 1;\n"),
			(
				"src/lib/harness.ts",
				"import { check } from './helper.js';\nimport './effects.js';\nexport function assertClean() { return check(); }\nexport function reset() { return 0; }\nexport function unrelated() { return 1; }\n",
			),
			(
				"src/lib/helper.ts",
				"export function check() { return 1; }\nexport function unused() { return 1; }\n",
			),
			("src/lib/effects.ts", "globalThis.x = 1;\n"),
			(
				"src/lib/server.ts",
				"export class Server {\n\tserve() { return 1; }\n\tother() { return 1; }\n}\n",
			),
			("src/lib/other.ts", "export const o = 1;\n"),
			("src/lib/test/a.test.ts", "test('a', () => 1);\n"),
		];
		let case = |path: &str, old: &str, new: &str| -> Option<String> {
			let head: Vec<(&str, String)> = files
				.iter()
				.map(|&(p, c)| {
					let c = if p == path {
						assert!(c.contains(old), "{p}");
						c.replacen(old, new, 1)
					} else {
						c.to_owned()
					};
					(p, c)
				})
				.collect();
			selection(&files, &refs(&head)).run_all
		};
		let harness = |m: &str| Some(format!("test harness (test/runner.js loads {m})"));
		assert_eq!(
			case("src/lib/harness.ts", "return 0;", "return 2;"),
			harness("src/lib/harness.ts")
		);
		assert_eq!(
			(
				case(
					"src/lib/harness.ts",
					"return check();",
					"return check() + 1;"
				),
				case(
					"src/lib/helper.ts",
					"check() { return 1;",
					"check() { return 2;"
				),
				// Load-time state of the modules it loads, like state that tests leave behind.
				case("src/lib/effects.ts", "= 1", "= 2"),
				case(
					"src/lib/server.ts",
					"serve() { return 1;",
					"serve() { return 2;"
				),
				case("src/lib/setup.ts", "= 1", "= 2"),
				case(
					"src/lib/harness.ts",
					"unrelated() { return 1;",
					"unrelated() { return 2;"
				),
				case(
					"src/lib/helper.ts",
					"unused() { return 1;",
					"unused() { return 2;"
				),
				case(
					"src/lib/server.ts",
					"other() { return 1;",
					"other() { return 2;"
				),
				case("src/lib/other.ts", "= 1", "= 2"),
				case("src/lib/test/a.test.ts", "=> 1", "=> 2"),
			),
			(
				harness("src/lib/harness.ts"),
				harness("src/lib/harness.ts"),
				None,
				harness("src/lib/server.ts"),
				harness("src/lib/setup.ts"),
				None,
				None,
				None,
				None,
				None
			)
		);
	}

	#[test]
	fn adding_and_moving_pure_declarations_selects_nothing() {
		let base = [
			(
				"src/app/lib.ts",
				"export const a = 1;\nexport const b = 2;\nexport function f() { return 3; }\n",
			),
			TEST_A,
		];
		let head = [
			(
				"src/app/lib.ts",
				"export function f() { return 3; }\nexport const a = 1;\nexport const c = 4;\nexport const b = 2;\n",
			),
			TEST_A,
		];
		assert_eq!(selected(&base, &head), Vec::<String>::new());
	}

	#[test]
	fn retargeting_an_export_selects_its_users() {
		let test = (
			"src/app/test/a.test.ts",
			"import { value } from '../lib.js';\ntest('a', () => value);\n",
		);
		let base = [
			(
				"src/app/lib.ts",
				"const a = 1;\nconst b = 2;\nexport { a as value, b };\n",
			),
			test,
		];
		let head = [
			(
				"src/app/lib.ts",
				"const a = 1;\nconst b = 2;\nexport { b as value, b };\n",
			),
			test,
		];
		assert_eq!(selected(&base, &head), vec!["src/app/test/a.test.ts"]);
	}

	#[test]
	fn retargeting_a_re_export_selects_its_users() {
		let modules = [
			("src/app/x.ts", "export const a = 1;\n"),
			("src/app/y.ts", "export const a = 2;\n"),
		];
		let base = [
			("src/app/lib.ts", "export { a } from './x.js';\n"),
			modules[0],
			modules[1],
			TEST_A,
		];
		let head = [
			("src/app/lib.ts", "export { a } from './y.js';\n"),
			modules[0],
			modules[1],
			TEST_A,
		];
		assert_eq!(selected(&base, &head), vec!["src/app/test/a.test.ts"]);
	}

	#[test]
	fn removing_an_export_selects_the_tests_that_used_it() {
		let mid = (
			"src/app/mid.ts",
			"import { a } from './lib.js';\nexport function g() { return a(); }\n",
		);
		let test = (
			"src/app/test/g.test.ts",
			"import { g } from '../mid.js';\ntest('g', () => g());\n",
		);
		let base = [
			(
				"src/app/lib.ts",
				"export function a() { return 1; }\nexport function b() { return 2; }\n",
			),
			mid,
			test,
		];
		let head = [
			("src/app/lib.ts", "export function b() { return 2; }\n"),
			mid,
			test,
		];
		assert_eq!(selected(&base, &head), vec!["src/app/test/g.test.ts"]);
	}

	#[test]
	fn removing_a_method_selects_the_tests_that_called_it() {
		let mid = (
			"src/app/mid.ts",
			"import { C } from './lib.js';\nexport function g() { return new C().m(); }\n",
		);
		let test = (
			"src/app/test/g.test.ts",
			"import { g } from '../mid.js';\ntest('g', () => g());\n",
		);
		let base = [
			(
				"src/app/lib.ts",
				"export class C {\n\tm() { return 1; }\n\tn() { return 2; }\n}\n",
			),
			mid,
			test,
		];
		let head = [
			(
				"src/app/lib.ts",
				"export class C {\n\tn() { return 2; }\n}\n",
			),
			mid,
			test,
		];
		assert_eq!(selected(&base, &head), vec!["src/app/test/g.test.ts"]);
	}

	#[test]
	fn deleted_and_renamed_tests_are_not_selected() {
		let helper = |v: &str| {
			(
				"src/app/lib.ts",
				format!("export function a() {{ return {v}; }}\n"),
			)
		};
		let (old, new) = (helper("1"), helper("2"));
		let t = |p: &'static str| (p, "import { a } from '../lib.js';\ntest('a', () => a());\n");
		let base = [
			(old.0, old.1.as_str()),
			t("src/app/test/a.test.ts"),
			t("src/app/test/b.test.ts"),
			t("src/app/test/c.test.ts"),
		];
		let head = [
			(new.0, new.1.as_str()),
			t("src/app/test/a.test.ts"),
			t("src/app/test/renamed.test.ts"),
		];
		let sel = selection(&base, &head);
		let expected = HashSet::from([
			"src/app/test/a.test.ts".to_owned(),
			"src/app/test/renamed.test.ts".to_owned(),
		]);
		assert_eq!(sel.decl, expected);
		assert_eq!(sel.file_all, expected);
		assert_eq!(sel.file_runtime, expected);
	}

	#[test]
	fn injected_globals_select_the_code_reading_them() {
		let files = [
			(
				"src/app/lib.ts",
				"export function a() { return globalThis._PRODUCT.name; }\nexport function b() { return 1; }\n",
			),
			(
				"src/app/test/a.test.ts",
				"import { a } from '../lib.js';\ntest('a', () => a());\n",
			),
			(
				"src/app/test/b.test.ts",
				"import { b } from '../lib.js';\ntest('b', () => b());\n",
			),
		];
		let with = |product: &'static str| -> Vec<(&str, &str)> {
			[("product.json", product)]
				.into_iter()
				.chain(files)
				.collect()
		};
		assert_eq!(
			selected(&with(r#"{"name":"a"}"#), &with(r#"{"name":"b"}"#)),
			vec!["src/app/test/a.test.ts"]
		);
	}

	#[test]
	fn path_aliases_resolve_imports() {
		let test = (
			"src/app/test/a.test.ts",
			"import { x } from 'lib/x.js';\ntest('a', () => x);\n",
		);
		let base = [("src/lib/x.ts", "export const x = 1;\n"), test];
		let head = [("src/lib/x.ts", "export const x = 2;\n"), test];
		assert_eq!(selected(&base, &head), vec!["src/app/test/a.test.ts"]);
	}

	#[test]
	fn run_everything_triggers_report_their_reason() {
		let runner = |content: &'static str| [("test/unit/index.js", content), TEST_A];
		assert_eq!(
			selection(&runner("1"), &runner("2")).run_all.as_deref(),
			Some("test runner (test/unit/index.js)")
		);
		let docs = |content: &'static str| [("test/unit/README.md", content), TEST_A];
		assert_eq!(selection(&docs("1"), &docs("2")).run_all, None);
		let broken = ("src/app/broken.ts", "export const = {;\n");
		let removed = selection(&[runner("1")[0], broken, TEST_A], &[TEST_A]);
		assert_eq!(
			removed.run_all.as_deref(),
			Some("test runner (test/unit/index.js)")
		);
	}

	#[test]
	fn static_methods_reach_their_siblings_through_this() {
		let executor = (
			"src/app/executor.ts",
			"export class Executor {\n\tstatic run(c) { return this._inner(c); }\n\tstatic _inner(c) { return c.apply(); }\n}\n",
		);
		let test = (
			"src/app/test/a.test.ts",
			"import { Executor } from '../executor.js';\nimport { Cmd } from '../cmd.js';\ntest('a', () => Executor.run(new Cmd()));\n",
		);
		let cmd = |v: &str| {
			(
				"src/app/cmd.ts",
				format!("export class Cmd {{ apply() {{ return {v}; }} }}\n"),
			)
		};
		let (old, new) = (cmd("1"), cmd("2"));
		assert_eq!(
			selected(
				&[executor, (old.0, old.1.as_str()), test],
				&[executor, (new.0, new.1.as_str()), test]
			),
			vec!["src/app/test/a.test.ts"]
		);
	}

	#[test]
	fn comments_next_to_members_of_the_same_name_select_nothing() {
		let p = |comment: &str| {
			(
				"src/app/p.ts",
				format!(
					"export class P {{\n\tequals(o) {{ return P.equals(this, o); }}\n\tstatic equals(a, b) {{\n{comment}\t\treturn a === b;\n\t}}\n}}\n"
				),
			)
		};
		let test = (
			"src/app/test/a.test.ts",
			"import { P } from '../p.js';\ntest('a', () => new P().equals(P.equals(1, 1)));\n",
		);
		let (old, new) = (p(""), p("\t\t// a comment\n"));
		assert_eq!(
			selected(
				&[(old.0, old.1.as_str()), test],
				&[(new.0, new.1.as_str()), test]
			),
			Vec::<String>::new()
		);
	}

	/// A test importing `read` from `src/app/lib.ts`.
	const TEST_READ: (&str, &str) = (
		"src/app/test/a.test.ts",
		"import { read } from '../lib.js';\ntest('a', () => read());\n",
	);

	/// The test files selected when `src/app/lib.ts` changes from `before` to `after`.
	fn selected_by_lib(before: &str, after: &str, others: &[(&str, &str)]) -> Vec<String> {
		let lib = |content| std::iter::once(("src/app/lib.ts", content));
		let base: Vec<(&str, &str)> = lib(before).chain(others.iter().copied()).collect();
		let head: Vec<(&str, &str)> = lib(after).chain(others.iter().copied()).collect();
		selected(&base, &head)
	}

	#[test]
	fn repository_paths_in_strings_select_their_readers() {
		let test = (
			"src/app/test/grammars.test.ts",
			"const grammars = ['data/syntaxes/JSON.tmLanguage.json', 'data/syntaxes/Regular Expressions (JS).tmLanguage', 'text/plain'];\ntest('a', () => load(grammars));\n",
		);
		let json = |c: &'static str| ("data/syntaxes/JSON.tmLanguage.json", c);
		let regex = |c: &'static str| ("data/syntaxes/Regular Expressions (JS).tmLanguage", c);
		assert_eq!(
			(
				selected(
					&[json("{}"), regex("a"), test],
					&[json("{ x"), regex("a"), test]
				),
				selected(
					&[json("{}"), regex("a"), test],
					&[json("{}"), regex("b"), test]
				),
			),
			(vec![test.0.to_owned()], vec![test.0.to_owned()])
		);
		// Strings that name no repository file are not packages either.
		let mut store = Store::new().unwrap();
		let snap = snapshot(&mut store, &[json("{}"), test]);
		let graph = store.build(&snap, for_tests()).unwrap();
		assert!(!graph.summary.packages.contains_key("text"));
	}

	#[test]
	fn repository_paths_depend_on_the_file_and_module_paths_on_what_it_loads() {
		let files = [
			("src/app/dep.ts", "export function start() { return 1; }\n"),
			(
				"src/app/main.ts",
				"import { start } from './dep.js';\nstart();\n",
			),
			// A fake tree whose file names happen to be repository paths: code does not run a
			// module that a path from the repository root names.
			(
				"src/app/test/tree.test.ts",
				"const tree = [{ path: 'src/app/main.ts' }];\ntest('a', () => tree);\n",
			),
			// An entry point by path alias, which a process runs.
			(
				"src/lib/starter.ts",
				"export function spawn() { return fork('lib/worker'); }\n",
			),
			(
				"src/lib/worker.ts",
				"import { start } from '../app/dep.js';\nstart();\n",
			),
			(
				"src/lib/test/starter.test.ts",
				"import { spawn } from '../starter.js';\ntest('a', () => spawn());\n",
			),
		];
		let changed = |path: &str, content: &'static str| -> Vec<String> {
			let head: Vec<(&str, &str)> = files
				.iter()
				.map(|&(p, c)| (p, if p == path { content } else { c }))
				.collect();
			selected(&files, &head)
		};
		assert_eq!(
			(
				changed("src/app/dep.ts", "export function start() { return 2; }\n"),
				changed(
					"src/app/main.ts",
					"// Starts.\nimport { start } from './dep.js';\nstart();\n"
				),
			),
			(
				vec!["src/lib/test/starter.test.ts".to_owned()],
				vec!["src/app/test/tree.test.ts".to_owned()]
			)
		);
	}

	#[test]
	fn reordering_members_with_load_time_effects_selects_their_users() {
		let test = (
			"src/app/test/a.test.ts",
			"import { values } from '../lib.js';\ntest('a', () => values.first);\n",
		);
		assert_eq!(
			selected_by_lib(
				"let n = 0;\nexport const values = { first: ++n, second: ++n };\n",
				"let n = 0;\nexport const values = { second: ++n, first: ++n };\n",
				&[test]
			),
			vec![test.0]
		);
	}

	#[test]
	fn reordering_properties_selects_the_users_of_the_whole_object() {
		let keys = (
			"src/app/test/keys.test.ts",
			"import { values } from '../lib.js';\ntest('a', () => Object.keys(values));\n",
		);
		let member = (
			"src/app/test/member.test.ts",
			"import { values } from '../lib.js';\ntest('a', () => values.a);\n",
		);
		assert_eq!(
			selected_by_lib(
				"export const values = { a: 1, b: 2 };\n",
				"export const values = { b: 2, a: 1 };\n",
				&[keys, member]
			),
			vec![keys.0]
		);
	}

	#[test]
	fn properties_that_a_later_spread_or_computed_key_can_overwrite_depend_on_the_object() {
		let imported = (
			"src/app/test/imported.test.ts",
			"import { values } from '../lib.js';\ntest('a', () => values.a);\n",
		);
		let local = (
			"src/app/test/local.test.ts",
			"import { readA } from '../lib.js';\ntest('a', () => readA());\n",
		);
		let lib = |(overrides, values): (&str, &str)| {
			format!(
				"const k = 'a';\nconst overrides = {overrides};\nexport const values = {values};\nexport function readA() {{ return values.a; }}\n"
			)
		};
		let case = |before, after| selected_by_lib(&lib(before), &lib(after), &[imported, local]);
		let both = || vec![imported.0.to_owned(), local.0.to_owned()];
		assert_eq!(
			(
				case(
					("{}", "{ a: 1, ...{ a: 2 } }"),
					("{}", "{ a: 1, ...{ a: 3 } }")
				),
				case(
					("{ a: 2 }", "{ a: 1, ...overrides }"),
					("{ a: 3 }", "{ a: 1, ...overrides }")
				),
				case(("{}", "{ a: 1, [k]: 2 }"), ("{}", "{ a: 1, [k]: 3 }")),
				// The properties after the last spread keep their own dependencies.
				case(
					("{}", "{ ...{ b: 0 }, a: 1, c: 2 }"),
					("{}", "{ ...{ b: 0 }, a: 1, c: 3 }")
				),
			),
			(both(), both(), both(), vec![])
		);
	}

	#[test]
	fn moving_methods_selects_nothing() {
		let test = (
			"src/app/test/a.test.ts",
			"import { C } from '../lib.js';\ntest('a', () => new C().f() + C.g());\n",
		);
		assert_eq!(
			selected_by_lib(
				"export class C {\n\tf() { return 1; }\n\tstatic g() { return 2; }\n\th() { return 3; }\n}\n",
				"export class C {\n\th() { return 3; }\n\tstatic g() { return 2; }\n\tf() { return 1; }\n}\n",
				&[test]
			),
			Vec::<String>::new()
		);
	}

	#[test]
	fn load_time_construction_runs_the_constructor() {
		let writer = (
			"src/app/writer.ts",
			"export class Writer { constructor(value) { globalThis.value = value; } }\n",
		);
		let cases = [
			// A local class whose constructor writes a global.
			"class Writer {\n\tconstructor(value) { globalThis.value = value; }\n}\nconst init = new Writer(1);\nexport function read() { return globalThis.value; }\n",
			// An imported class: its constructor may have effects.
			"import { Writer } from './writer.js';\nconst init = new Writer(1);\nexport function read() { return 1; }\n",
			// A local class inheriting the constructor of an imported class.
			"import { Writer } from './writer.js';\nclass Derived extends Writer { }\nconst init = new Derived(1);\nexport function read() { return 1; }\n",
		];
		for before in cases {
			let after = before.replace("(1)", "(2)");
			assert_eq!(
				selected_by_lib(before, &after, &[TEST_READ, writer]),
				vec![TEST_READ.0],
				"{before}"
			);
		}
		// Constructing built-in values has no effects outside the module.
		assert_eq!(
			selected_by_lib(
				"const cache = new Map([[1, 'a']]);\nexport function read() { return 1; }\n",
				"const cache = new Map([[1, 'b']]);\nexport function read() { return 1; }\n",
				&[TEST_READ]
			),
			Vec::<String>::new()
		);
	}

	#[test]
	fn load_time_mutations_make_state_depend_on_the_writer() {
		let cases = [
			"const state = [];\nconst init = state.push(1);\nexport function read() { return state[0]; }\n",
			"const state = new Map();\nconst init = state.set('a', 1);\nexport function read() { return state.get('a'); }\n",
			"const state = {};\nconst init = (state.value = 1);\nexport function read() { return state.value; }\n",
			"const state = { list: [] };\nconst init = state.list.push(1);\nexport function read() { return state.list[0]; }\n",
			"const state = [];\nfunction add(x) { state.push(x); }\nconst init = add(1);\nexport function read() { return state[0]; }\n",
			"let n = 0;\nfunction assign(x) { n = x; }\nconst init = assign(1);\nexport function read() { return n; }\n",
			"const state = [];\nfunction fill(s, x) { s.push(x); }\nconst init = fill(state, 1);\nexport function read() { return state[0]; }\n",
			"let n = 0;\nclass W { constructor(x) { n = x; } }\nconst init = new W(1);\nexport function read() { return n; }\n",
			"class C {\n\tstatic list = [];\n\tstatic read() { return C.list[0]; }\n}\nconst init = C.list.push(1);\nexport function read() { return C.read(); }\n",
		];
		for before in cases {
			let after = before.replace("1)", "2)").replace("= 1)", "= 2)");
			assert_ne!(before, after);
			assert_eq!(
				selected_by_lib(before, &after, &[TEST_READ]),
				vec![TEST_READ.0],
				"{before}"
			);
		}
	}

	#[test]
	fn static_accessor_pairs_are_one_dependency() {
		let test = (
			"src/app/test/a.test.ts",
			"import { Value } from '../lib.js';\ntest('a', () => { Value.value = 1; return Value.value; });\n",
		);
		let lib = |setter: &str| {
			format!(
				"let n = 0;\nexport class Value {{\n\tstatic get value() {{ return n; }}\n\tstatic set value(v) {{ n = {setter}; }}\n}}\n"
			)
		};
		assert_eq!(
			selected_by_lib(&lib("v"), &lib("v + 1"), &[test]),
			vec![test.0]
		);
	}

	#[test]
	fn constructing_a_class_runs_its_constructor_not_its_methods() {
		let other = (
			"src/app/test/other.test.ts",
			"import { other } from '../lib.js';\ntest('a', () => other());\n",
		);
		let user = (
			"src/app/test/user.test.ts",
			"import { access } from '../lib.js';\ntest('a', () => access.run());\n",
		);
		let register = (
			"src/app/register.ts",
			"export function register(x) { globalThis.x = x; }\n",
		);
		let lib = |class: &str| {
			format!(
				"import {{ register }} from './register.js';\n{class}\nexport const access = new Impl();\nexport function other() {{ return 1; }}\n"
			)
		};
		let cases = [
			// Methods run when called: only the users of the instance depend on them.
			(
				"class Impl { run() { register(1); } }",
				"class Impl { run() { register(2); } }",
				vec![user.0],
			),
			// The constructor runs at load time: every test loading the module depends on it.
			(
				"class Impl { constructor() { register(1); } run() { } }",
				"class Impl { constructor() { register(2); } run() { } }",
				vec![other.0, user.0],
			),
			// So do the methods it calls.
			(
				"class Impl { constructor() { this.init(); } init() { register(1); } run() { } }",
				"class Impl { constructor() { this.init(); } init() { register(2); } run() { } }",
				vec![other.0, user.0],
			),
		];
		for (before, after, expected) in cases {
			assert_eq!(
				selected_by_lib(&lib(before), &lib(after), &[other, user, register]),
				expected,
				"{before}"
			);
		}
	}

	#[test]
	fn moving_a_read_across_a_load_time_mutation_selects_its_readers() {
		let test = (
			"src/app/test/a.test.ts",
			"import { snapshot } from '../lib.js';\ntest('a', () => snapshot);\n",
		);
		let lib = |body: &str| format!("export const state = {{ items: [] as number[] }};\n{body}");
		let case = |before: &str, after: &str| selected_by_lib(&lib(before), &lib(after), &[test]);
		let (push, read) = (
			"state.items.push(1);\n",
			"export const snapshot = state.items.length;\n",
		);
		assert_eq!(
			(
				case(&format!("{push}{read}"), &format!("{read}{push}")),
				// Without a load-time mutation, the order of reads does not matter.
				case(
					&format!("{read}export const other = state.items;\n"),
					&format!("export const other = state.items;\n{read}")
				),
			),
			(vec![test.0.to_owned()], vec![])
		);
	}

	#[test]
	fn functions_passed_to_load_time_calls_run_at_load_time() {
		let test = (
			"src/app/test/a.test.ts",
			"import { state } from '../lib.js';\ntest('a', () => state.count);\n",
		);
		let lib = |n: u32| {
			format!(
				"export const state = {{ count: 0 }};\nfunction write(x: number) {{ state.count += x * {n}; return x; }}\nexport const init = [1].map(write);\n"
			)
		};
		assert_eq!(selected_by_lib(&lib(1), &lib(2), &[test]), vec![test.0]);
	}

	#[test]
	fn object_methods_that_change_their_argument_write_it() {
		let test = (
			"src/app/test/a.test.ts",
			"import { config } from '../lib.js';\ntest('a', () => config.mode);\n",
		);
		// In declarations: a change of a top-level statement already selects every importer.
		let case = |before: &str, after: &str| {
			let lib = |call: &str| format!("export const config = {{ mode: 1 }};\n{call}");
			selected_by_lib(&lib(before), &lib(after), &[test])
		};
		let a = || vec![test.0.to_owned()];
		assert_eq!(
			(
				case(
					"export const patched = Object.defineProperties(config, { mode: { value: 2 } });\n",
					"export const patched = Object.defineProperties(config, { mode: { value: 3 } });\n"
				),
				case(
					"export const merged = Object.assign(config, { mode: 2 });\n",
					"export const merged = Object.assign(config, { mode: 3 });\n"
				),
				// A frozen object rejects writes to its members.
				case("", "export const frozen = Object.freeze(config);\n"),
				// Reading the object does not change it.
				case(
					"export const keys = Object.keys(config);\n",
					"export const keys = Object.entries(config);\n"
				),
			),
			(a(), a(), a(), vec![])
		);
	}

	#[test]
	fn whole_module_references_reach_through_cyclic_re_exports() {
		// a and b re-export each other, and a re-exports c.
		let files = |value: &str| -> Vec<(&str, String)> {
			vec![
				(
					"src/app/a.ts",
					"export * from './b.js';\nexport * from './c.js';\n".to_owned(),
				),
				(
					"src/app/b.ts",
					"export * from './a.js';\nexport const own = 1;\n".to_owned(),
				),
				("src/app/c.ts", format!("export const value = {value};\n")),
				(
					"src/app/test/a.test.ts",
					"import * as ns from '../a.js';\ntest('a', () => Object.keys(ns));\n"
						.to_owned(),
				),
				(
					"src/app/test/b.test.ts",
					"import * as ns from '../b.js';\ntest('b', () => Object.keys(ns));\n"
						.to_owned(),
				),
			]
		};
		let (base, head) = (files("1"), files("2"));
		assert_eq!(
			selected(&refs(&base), &refs(&head)),
			vec!["src/app/test/a.test.ts", "src/app/test/b.test.ts"]
		);
	}

	#[test]
	fn implementing_an_interface_of_a_package_through_analyzed_types_reaches_all_methods() {
		let test = (
			"src/app/test/a.test.ts",
			"import { C } from '../lib.js';\ntest('a', () => new C());\n",
		);
		let types = (
			"src/app/types.ts",
			"export type { IAddon } from 'xterm';\nimport type { IDisposable as D } from 'xterm';\nexport type IDisposable = D;\nexport interface IMyAddon extends IAddon { extra(): void }\nexport interface ILocal { activate(): void }\nexport * from './more.js';\n",
		);
		let more = (
			"src/app/more.ts",
			"import type { IAddon } from 'xterm';\nexport interface IFromStar extends IAddon {}\n",
		);
		let case = |name: &str| -> Vec<String> {
			let lib = |value: u32| {
				format!(
					"import type {{ {name} }} from './types.js';\nexport class C implements {name} {{ activate() {{ return {value}; }} }}\n"
				)
			};
			selected_by_lib(&lib(1), &lib(2), &[test, types, more])
		};
		let a = || vec![test.0.to_owned()];
		assert_eq!(
			(
				case("IAddon"),
				case("IDisposable"),
				case("IMyAddon"),
				case("IFromStar"),
				// An interface declared in analyzed code: only code that uses the name reaches it.
				case("ILocal"),
			),
			(a(), a(), a(), a(), vec![])
		);
	}

	#[test]
	fn methods_that_unanalyzed_code_calls_are_reached_with_their_class() {
		// Node.js streams call `_flush`, the DOM calls `connectedCallback` and an npm package calls
		// the methods of its interfaces: no analyzed code uses their names.
		let test = (
			"src/app/test/a.test.ts",
			"import { C } from '../lib.js';\ntest('a', () => new C());\n",
		);
		let others = [
			test,
			(
				"src/app/base.ts",
				"import { Transform } from 'stream';\nexport class Base extends Transform {}\n",
			),
			(
				"src/app/streams.ts",
				"export { Transform } from 'stream';\n",
			),
			("src/app/plain.ts", "export class Plain {}\n"),
		];
		let case = |header: &str, method: &str| -> Vec<String> {
			let lib = |value: u32| format!("{header} {{ {method}() {{ return {value}; }} }}\n");
			selected_by_lib(&lib(1), &lib(2), &others)
		};
		let a = || vec![test.0.to_owned()];
		assert_eq!(
			(
				case(
					"import { Transform } from 'stream';\nexport class C extends Transform",
					"_flush"
				),
				case("export class C extends HTMLElement", "connectedCallback"),
				case(
					"import type { IAddon } from 'xterm';\nexport class C implements IAddon",
					"activate"
				),
				// Through an analyzed superclass, or a module that re-exports the package's class.
				case(
					"import { Base } from './base.js';\nexport class C extends Base",
					"_flush"
				),
				case(
					"import { Transform } from './streams.js';\nexport class C extends Transform",
					"_flush"
				),
				// Analyzed heritage: only code that uses the name reaches the method.
				case(
					"import { Plain } from './plain.js';\nexport class C extends Plain",
					"_flush"
				),
				case(
					"interface ILocal { activate(): void }\nexport class C implements ILocal",
					"activate"
				),
			),
			(a(), a(), a(), a(), a(), vec![], vec![])
		);
	}

	#[test]
	fn load_time_calls_of_static_methods_run_them() {
		let lib = |v: &str| {
			format!(
				"import {{ register }} from './register.js';\nclass Registry {{ static add(x) {{ register(x + {v}); }} }}\nconst init = Registry.add(1);\nexport function read() {{ return 1; }}\n"
			)
		};
		let register = (
			"src/app/register.ts",
			"export function register(x) { globalThis.x = x; }\n",
		);
		assert_eq!(
			selected_by_lib(&lib("1"), &lib("2"), &[TEST_READ, register]),
			vec![TEST_READ.0]
		);
	}

	#[test]
	fn data_folders_select_the_tests_that_name_them() {
		let snapshot_test = |p: &'static str, helper: &'static str| {
			(
				p,
				match helper {
					"./" => {
						"import { assertSnapshot } from './snapshot.js';\ntest('a', () => assertSnapshot(1));\n"
					}
					_ => {
						"import { assertSnapshot } from '../snapshot.js';\ntest('a', () => assertSnapshot(1));\n"
					}
				},
			)
		};
		let files = [
			// A helper that computes paths into the __snapshots__ folder next to the running test.
			(
				"src/app/test/snapshot.ts",
				"export function assertSnapshot(v) { return read(testDir() + '/__snapshots__/' + v); }\n",
			),
			snapshot_test("src/app/test/a.test.ts", "./"),
			snapshot_test("src/app/test/b.test.ts", "./"),
			("src/app/test/plain.test.ts", "test('a', () => 1);\n"),
			snapshot_test("src/app/test/nested/c.test.ts", "../"),
			// A test that names a folder in a template literal.
			(
				"src/app/test/cases.test.ts",
				"test('a', () => read(`${dir}${sep}test-cases${sep}${name}`));\n",
			),
			("src/app/test/__snapshots__/a_title.0.snap", "1"),
			("src/app/test/test-cases/case.jsonl", "1"),
			// A folder with modules is not test data.
			("src/app/test/helpers/h.ts", "export const h = 'helpers';\n"),
			("src/app/test/helpers/data.json", "1"),
			("src/app/other/__snapshots__/x.snap", "1"),
		];
		let changed = |path: &str| -> Vec<String> {
			let head: Vec<(&str, &str)> = files
				.iter()
				.map(|&(p, c)| (p, if p == path { "2" } else { c }))
				.collect();
			selected(&files, &head)
		};
		let added: Vec<(&str, &str)> = files
			.iter()
			.copied()
			.chain([("src/app/test/nested/__snapshots__/c.snap", "1")])
			.collect();
		assert_eq!(
			(
				changed("src/app/test/__snapshots__/a_title.0.snap"),
				selected(&files, &added),
				changed("src/app/test/test-cases/case.jsonl"),
				changed("src/app/test/helpers/data.json"),
				changed("src/app/other/__snapshots__/x.snap"),
			),
			(
				vec![
					"src/app/test/a.test.ts".to_owned(),
					"src/app/test/b.test.ts".to_owned()
				],
				vec!["src/app/test/nested/c.test.ts".to_owned()],
				vec!["src/app/test/cases.test.ts".to_owned()],
				vec![],
				vec![]
			)
		);
	}

	#[test]
	fn module_loader_calls_depend_on_the_package() {
		let mut store = Store::new().unwrap();
		let snap = snapshot(
			&mut store,
			&[
				(
					"src/app/lib.ts",
					"export function load() { return loadModule('pkg-x', 'lib/x.js'); }\nexport function other() { return amd.loadModule('pkg-y', 'y.js'); }\n",
				),
				(
					"src/app/test/a.test.ts",
					"import { load } from '../lib.js';\ntest('a', () => load());\n",
				),
				(
					"src/app/test/b.test.ts",
					"import { other } from '../lib.js';\ntest('b', () => other());\n",
				),
			],
		);
		let graph = store.build(&snap, for_tests()).unwrap();
		let tests_of = |package: &str| dependent_tests(&graph, graph.summary.packages[package]);
		assert_eq!(
			(tests_of("pkg-x"), tests_of("pkg-y")),
			(
				vec!["src/app/test/a.test.ts".to_owned()],
				vec!["src/app/test/b.test.ts".to_owned()]
			)
		);
	}

	#[test]
	fn computed_paths_read_the_data_files_of_their_folder() {
		let files = [
			// A helper that reads expected output through an alias path: `lib/` is `src/lib/`. Its
			// path can name any file of the folder, but modules there are code, not data.
			(
				"src/lib/test/node/mapperUtils.ts",
				"export function expected(file) { return read(`lib/test/node/${file}`); }\n",
			),
			(
				"src/lib/test/node/mapper.test.ts",
				"import { expected } from './mapperUtils.js';\ntest('a', () => expected('mac_de.txt'));\n",
			),
			("src/lib/test/node/other.test.ts", "test('a', () => 1);\n"),
			// Names that are not paths of data files: no data file has the static start and end.
			(
				"src/lib/test/node/display.test.ts",
				"test('a', () => [`./file${i}.ts`, `../My output ${x}.txt`]);\n",
			),
			// A static start of the file name: `mac_${variant}.txt`.
			(
				"src/lib/test/node/mac.test.ts",
				"test('a', () => read(`lib/test/node/mac_${variant}.txt`));\n",
			),
			("src/lib/test/node/mac_de.txt", "1"),
			("src/lib/test/node/win_de.txt", "1"),
			// Paths relative to the module, and from the repository root.
			(
				"src/lib/test/rel/rel.test.ts",
				"test('a', () => read(`./${name}.json`));\n",
			),
			("src/lib/test/rel/case.json", "1"),
			(
				"src/lib/test/root/root.test.ts",
				"test('a', () => read(`src/lib/test/root/${name}.txt`));\n",
			),
			("src/lib/test/root/case.txt", "1"),
			// A computed path at the top of the tree is too broad to follow.
			(
				"src/lib/test/broad.test.ts",
				"test('a', () => read(`src/${name}`));\n",
			),
			("src/lib/data.json", "1"),
		];
		let changed = |path: &str| -> Vec<String> {
			let head: Vec<(&str, &str)> = files
				.iter()
				.map(|&(p, c)| {
					(
						p,
						if p != path {
							c
						} else if p.ends_with(".ts") {
							"test('a', () => 2);\n"
						} else {
							"2"
						},
					)
				})
				.collect();
			selected(&files, &head)
		};
		assert_eq!(
			(
				changed("src/lib/test/node/mac_de.txt"),
				changed("src/lib/test/node/win_de.txt"),
				changed("src/lib/test/node/other.test.ts"),
				changed("src/lib/test/rel/case.json"),
				changed("src/lib/test/root/case.txt"),
				changed("src/lib/data.json"),
			),
			(
				vec![
					"src/lib/test/node/mac.test.ts".to_owned(),
					"src/lib/test/node/mapper.test.ts".to_owned()
				],
				vec!["src/lib/test/node/mapper.test.ts".to_owned()],
				vec!["src/lib/test/node/other.test.ts".to_owned()],
				vec!["src/lib/test/rel/rel.test.ts".to_owned()],
				vec!["src/lib/test/root/root.test.ts".to_owned()],
				vec![]
			)
		);
	}

	#[test]
	fn cached_methods_keep_their_gates_when_the_base_class_changes() {
		let mut store = Store::new().unwrap();
		let mut method = None;
		let mut snap = snapshot_with(
			&mut store,
			&[
				("src/app/base.ts", "export { Base } from 'external';"),
				(
					"src/app/lib.ts",
					"import { Base } from './base.js'; export class C extends Base { flush() {} }",
				),
				(
					"src/app/test/a.test.ts",
					"import { C } from '../lib.js'; test('a', () => new C());",
				),
			],
			|facts| {
				if let Some(i) = facts.decls.iter().position(|d| d.gate == name_id("flush")) {
					method = Some(i as u32);
				}
			},
		);
		let external = store.build(&snap, for_tests()).unwrap();
		let local = snapshot(&mut store, &[("src/app/base.ts", "export class Base {}")]);
		snap.entries[0] = local.entries[0].clone();
		let internal = store.build(&snap, for_tests()).unwrap();
		let selected =
			|graph: &Graph| dependent_tests(graph, graph.summary.base[1] + method.unwrap());
		assert_eq!(selected(&external), ["src/app/test/a.test.ts"]);
		assert!(selected(&internal).is_empty());
	}

	#[test]
	fn distinct_method_names_survive_the_graph_worker_boundary() {
		let mut store = Store::new().unwrap();
		let mut seed = None;
		let snap = snapshot_with(
			&mut store,
			&[
				("src/app/lib.ts", "export class Service { send() {} }"),
				(
					"src/app/test/a.test.ts",
					"import { Service } from '../lib.js'; new Service().send();",
				),
				(
					"src/app/test/b.test.ts",
					"import { Service } from '../lib.js'; new Service().other();",
				),
			],
			|module| {
				for (i, decl) in module.decls.iter_mut().enumerate() {
					if decl.gate == name_id("send") {
						decl.gate = u64::MAX;
						seed = Some(i as u32);
					}
					for id in &mut decl.uses {
						if *id == name_id("send") {
							*id = u64::MAX;
						} else if *id == name_id("other") {
							*id = u64::MAX - 2;
						}
					}
				}
			},
		);
		let graph = store.build(&snap, for_tests()).unwrap();
		assert_eq!(
			dependent_tests(&graph, seed.unwrap()),
			["src/app/test/a.test.ts"]
		);
	}

	#[test]
	fn paths_explain_how_a_test_reaches_a_change() {
		let test = (
			"src/app/test/a.test.ts",
			"test('a', async () => { const { Service } = await import('../lib.js'); return new Service().send(); });\n",
		);
		let lib = |body| ("src/app/lib.ts", body);
		let base = [lib("export class Service { send() { return 1; } }\n"), test];
		let head = [lib("export class Service { send() { return 2; } }\n"), test];
		let mut store = Store::new().unwrap();
		let (snap, seeds) = (
			snapshot(&mut store, &head),
			selection(&base, &head).head_seeds,
		);
		let graph = store.build(&snap, for_tests()).unwrap();
		let roots: Vec<u32> = graph
			.file_nodes(snap.find(test.0).unwrap() as usize)
			.collect();
		let path = graph.path_from(&roots, &seeds).unwrap().unwrap();
		let report = graph.explain(test.0, None, true, &path, &[]).unwrap();
		assert_eq!(
			report,
			concat!(
				"src/app/test/a.test.ts :: <init>\n",
				"  -> src/app/lib.ts (whole module)\n",
				"  -> src/app/lib.ts :: Service.prototype.send  (method opened by its name in src/app/test/a.test.ts :: <init>)  (changed)"
			)
		);
	}
}
