/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! ripple: a content-addressed change impact engine for TypeScript repositories (prototype).

mod analyze;
mod config;
mod deps;
mod engine;
mod git;
mod graph;
mod worker;

use std::path::Path;
use std::process::ExitCode;
use std::time::Instant;

use anyhow::Result;
use serde::Deserialize;

use crate::config::{Config, Role};
use crate::engine::Engine;
use crate::graph::Graph;

#[derive(Deserialize)]
struct Invocation {
	config: String,
	repo: String,
	operation: Result<Operation, String>,
}

#[derive(Deserialize)]
enum Operation {
	Stats(String),
	Affected(String, String),
	Analyze(String),
	Plan(String, String, Option<String>),
	Blame(String, String, String),
	Why(String, String, String),
	Replay(String, String, Option<String>, bool),
}

fn main() -> Result<ExitCode> {
	let mut worker = Config::worker()?;
	let reply: Result<Invocation, String> =
		worker.request(std::env::args().skip(1).collect::<Vec<_>>())?;
	let request = reply.map_err(anyhow::Error::msg)?;
	let config = Config::load(Path::new(&request.config), worker)?;
	let (snapshots, repo) = git::Snapshots::open(&request.repo)?;
	let engine = Engine::new(snapshots, &config);
	match request.operation.map_err(anyhow::Error::msg)? {
		Operation::Stats(rev) => stats(engine, &rev),
		Operation::Affected(base, head) => report_tests(engine, &base, &head, true, None),
		Operation::Plan(base, head, out) => {
			report_tests(engine, &base, &head, false, out.as_deref())
		}
		Operation::Blame(test, since, until) => {
			return history(engine, &since, &until, History::Blame(&test));
		}
		Operation::Why(test, base, head) => why(engine, &test, &base, &head),
		Operation::Replay(since, until, out, hubs) => {
			return history(
				engine,
				&since,
				&until,
				History::Replay {
					out: out.as_deref(),
					hubs,
				},
			);
		}
		Operation::Analyze(path) => {
			let source = std::fs::read_to_string(repo.join(&path))?;
			let facts = analyze::analyze(&path, &source, &config)?;
			println!(
				"role={:?} global_effects={} decls={} loads={}",
				config.classify(&[&path])?[0].role,
				facts.global_effects,
				facts.decls.len(),
				facts.loads.len()
			);
			Ok(())
		}
	}?;
	Ok(ExitCode::SUCCESS)
}

fn stats(mut engine: Engine<'_>, rev: &str) -> Result<()> {
	let t = Instant::now();
	let snap = engine.snapshot(rev)?;
	let analyze_ms = t.elapsed().as_millis();
	let t = Instant::now();
	let graph = Graph::build(&snap, engine.config)?;
	let link_ms = t.elapsed().as_millis();
	println!("{}", graph.stats(analyze_ms, link_ms)?);
	Ok(())
}

fn report_tests(
	mut engine: Engine<'_>,
	base: &str,
	head: &str,
	explain: bool,
	out_dir: Option<&str>,
) -> Result<()> {
	let t = Instant::now();
	let config = engine.config;
	let bs = engine.snapshot(base)?;
	let hs = engine.snapshot(head)?;
	let (bg, hg) = (Graph::build(&bs, config)?, Graph::build(&hs, config)?);
	let changes = engine.snapshots.changes(base, head)?;
	let sel = engine.select(&bs, &bg, &hs, &hg, &changes, explain)?;

	let tests: Vec<_> = hs
		.entries
		.iter()
		.filter(|e| e.class.role.is_test())
		.map(|e| {
			(
				e.path.as_ref(),
				e.class.role,
				e.facts.as_ref().map_or(0, |f| f.tests),
				sel.decl.contains(&e.path),
			)
		})
		.collect();
	let mut worker = config.session()?;
	let mut input = serde_json::json!({
		"tests": tests,
		"changedDeclarations": sel.changed_decls,
		"changedFiles": changes.len(),
		"runAll": sel.run_all,
		"runAllIntegration": sel.run_all_integration,
		"outDir": out_dir,
	});
	if explain {
		input["affected"] = serde_json::json!({
			"fileAll": sel.file_all.len(),
			"fileRuntime": sel.file_runtime.len(),
			"elapsedMs": t.elapsed().as_millis(),
		});
		let (files, diagnostic): (String, String) = worker.request(input)?;
		print!("{files}");
		eprintln!("{diagnostic}");
		return Ok(());
	}
	let (json, reason, integration_reason): (String, String, String) = worker.request(input)?;
	println!("{json}");
	eprintln!("{reason}\n{integration_reason}");
	if let Some(errno) = worker.reply::<Option<i32>>()? {
		return Err(std::io::Error::from_raw_os_error(errno).into());
	}
	Ok(())
}

/// Explains why a change selects a test: a path from the test's code to what the change changed,
/// through the declarations, whole modules, packages and globals in between.
fn why(mut engine: Engine<'_>, test: &str, base: &str, head: &str) -> Result<()> {
	let config = engine.config;
	let bs = engine.snapshot(base)?;
	let hs = engine.snapshot(head)?;
	let (bg, hg) = (Graph::build(&bs, config)?, Graph::build(&hs, config)?);
	let changes = engine.snapshots.changes(base, head)?;
	let sel = engine.select(&bs, &bg, &hs, &hg, &changes, false)?;
	let selected = sel.decl.contains(test);
	let mut trace = (&hs, &hg, Vec::new());
	if selected && sel.run_all.is_none() {
		// Only the base graph has the code that the change removed.
		for (snap, graph, seeds) in [(&hs, &hg, &sel.head_seeds), (&bs, &bg, &sel.base_seeds)] {
			let Some(f) = snap.find(test) else {
				continue;
			};
			let roots: Vec<u32> = graph.file_nodes(f as usize).collect();
			if let Some(path) = graph.path_from(&roots, seeds)? {
				trace = (snap, graph, path);
				break;
			}
		}
	}
	let (snap, graph, path) = trace;
	let mut reads = Vec::new();
	if let Some(&(seed, _)) = path.last() {
		for change in &changes {
			let p = change.path.as_str();
			let data = !bs.role(p).is_module() && !hs.role(p).is_module();
			if graph.readers(p, data).0.contains(&seed) {
				reads.push(p);
			}
		}
	}
	let report = graph.explain(snap, test, sel.run_all.as_deref(), selected, &path, &reads)?;
	println!("{report}");
	Ok(())
}

enum History<'a> {
	Blame(&'a str),
	Replay { out: Option<&'a str>, hubs: bool },
}

fn history(
	mut engine: Engine<'_>,
	since: &str,
	until: &str,
	mode: History<'_>,
) -> Result<ExitCode> {
	let config = engine.config;
	let (parent, commits) = match mode {
		History::Blame(test) => engine.snapshots.blame_range(since, until, test)?,
		History::Replay { out, hubs } => engine.snapshots.replay_range(since, until, out, hubs)?,
	};
	let start = Instant::now();
	let mut base = engine.snapshot(&parent)?;
	let mut bg = Graph::build(&base, config)?;
	if matches!(mode, History::Replay { .. }) {
		let initial = engine
			.snapshots
			.replay_initial(engine.analyzed, start.elapsed().as_millis())?;
		eprintln!("{initial}");
	}
	for _ in 0..commits {
		let t = Instant::now();
		let changes = engine.snapshots.next_changes()?;
		let head = engine.apply(&base, &changes)?;
		let hg = Graph::build(&head, config)?;
		let sel = engine.select(&base, &bg, &head, &hg, &changes, false)?;
		let step = match mode {
			History::Blame(test) => serde_json::json!({
				"selected": sel.decl.contains(test),
				"integration": head.role(test) == Role::IntegrationTest,
				"runAll": sel.run_all,
				"runAllIntegration": sel.run_all_integration,
			}),
			History::Replay { hubs, .. } => {
				let ms = t.elapsed().as_millis();
				let modules = changes
					.iter()
					.any(|c| head.role(&c.path).is_module() || base.role(&c.path).is_module());
				let work = hg.replay_work(&head, &sel, hubs)?;
				serde_json::json!({
					"ms": ms, "work": work, "modules": modules, "changed": changes.len(),
					"packages": sel.packages, "changedDecls": sel.changed_decls,
					"runAll": sel.run_all, "runAllIntegration": sel.run_all_integration,
				})
			}
		};
		if let Some(line) = engine.snapshots.history_step(step)? {
			println!("{line}");
		}
		base = head;
		bg = hg;
	}
	match mode {
		History::Blame(_) => eprintln!(
			"{}",
			engine
				.snapshots
				.blame_summary(start.elapsed().as_millis())?
		),
		History::Replay { .. } => {
			let (summary, error) = engine.snapshots.replay_summary()?;
			println!("{summary}");
			if let Some(message) = error {
				eprintln!("Error: {message}");
				return Ok(ExitCode::from(101));
			}
		}
	}
	Ok(ExitCode::SUCCESS)
}
