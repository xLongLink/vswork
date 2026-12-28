/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! Maps `package.json` and `package-lock.json` changes to the npm packages they affect, so a
//! dependency bump only selects the tests that load the bumped package.

use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};

use crate::config::{Config, Scope};
use crate::graph::BUILTINS;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunnerRoot {
	pub path: String,
	pub group: String,
	pub scope: Scope,
}

#[derive(Default, Serialize)]
pub struct RunnerSnapshot<'a> {
	pub roots: Vec<RunnerRoot>,
	pub paths: Vec<&'a str>,
	pub targets: Vec<&'a str>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageFiles {
	pub before: Option<String>,
	pub after: Option<String>,
	pub lock_changed: bool,
	pub lock_before: Option<String>,
	pub lock_after: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DepImpact {
	pub run_all: Option<String>,
	/// Why every integration test must run: a package that only the scripts of
	/// `runEveryIntegrationTest` load changed.
	pub run_all_integration: Option<String>,
	pub packages: Vec<String>,
	/// A `package.json` field that code can read at runtime changed.
	pub package_json: bool,
}

impl DepImpact {
	pub fn analyze(
		config: &Config,
		files: PackageFiles,
		snapshot: RunnerSnapshot<'_>,
		changed: &[&str],
		scan: impl FnMut(&str) -> Result<Vec<String>>,
	) -> Result<Self> {
		let input = serde_json::json!({
			"config": {
				"testScripts": config.test_scripts,
				"ignoredFields": config.ignored_fields,
				"toolchain": config.toolchain,
				"aliases": config.aliases().iter().map(|(prefix, _)| prefix).collect::<Vec<_>>(),
				"builtins": BUILTINS,
			},
			"files": files,
			"snapshot": snapshot,
			"changed": changed,
		});
		run_bun(input, scan)
	}
}

#[derive(Deserialize)]
pub struct HarnessModule {
	pub file: usize,
	pub runners: Vec<usize>,
}

pub fn harness_modules(
	config: &Config,
	paths: Vec<&str>,
	sources: Vec<String>,
) -> Result<Vec<HarnessModule>> {
	#[derive(Deserialize)]
	struct HarnessResult {
		modules: Vec<HarnessModule>,
	}
	let input = serde_json::json!({"harness": {"aliases": config.aliases(), "paths": paths, "sources": sources}});
	let result: HarnessResult = run_bun(input, |_| anyhow::bail!("unexpected script request"))?;
	Ok(result.modules)
}

fn run_bun<T: serde::de::DeserializeOwned>(
	input: serde_json::Value,
	mut scan: impl FnMut(&str) -> Result<Vec<String>>,
) -> Result<T> {
	// Embed the same classifier as CI so historical revisions supply data only.
	let mut child = Command::new("bun")
		.arg("--no-env-file")
		.arg(if cfg!(windows) {
			"--config=NUL"
		} else {
			"--config=/dev/null"
		})
		.args(["-e", include_str!("../packageImpact.ts")])
		.stdin(Stdio::piped())
		.stdout(Stdio::piped())
		.spawn()
		.context("cannot start Bun for dependency analysis")?;
	#[derive(Deserialize)]
	#[serde(untagged)]
	enum Reply<T> {
		Scan(Vec<String>),
		Done(T),
	}
	let mut exchange = || -> Result<T> {
		let mut stdin = child.stdin.take().context("missing Bun stdin")?;
		let stdout = child.stdout.take().context("missing Bun stdout")?;
		writeln!(stdin, "{}", serde_json::to_string(&input)?)?;
		for line in BufReader::new(stdout).lines() {
			match serde_json::from_str(&line?)? {
				Reply::Done(impact) => return Ok(impact),
				Reply::Scan(paths) => {
					let imports = paths
						.iter()
						.map(|path| scan(path))
						.collect::<Result<Vec<_>>>()?;
					writeln!(stdin, "{}", serde_json::to_string(&imports)?)?;
				}
			}
		}
		anyhow::bail!("Bun returned no dependency analysis")
	};
	let result = exchange();
	let status = child.wait()?;
	let impact = result?;
	ensure!(
		status.success(),
		"Bun dependency analysis failed: {}",
		status
	);
	Ok(impact)
}

#[cfg(test)]
mod tests {
	use super::*;
	use crate::config::for_tests;

	fn manifest(before: &str, after: &str) -> PackageFiles {
		PackageFiles {
			before: Some(before.into()),
			after: Some(after.into()),
			..Default::default()
		}
	}

	fn lockfile(before: &str, after: &str) -> PackageFiles {
		PackageFiles {
			lock_changed: true,
			lock_before: Some(before.into()),
			lock_after: Some(after.into()),
			..Default::default()
		}
	}

	fn analyze(files: PackageFiles) -> DepImpact {
		DepImpact::analyze(
			for_tests(),
			files,
			RunnerSnapshot::default(),
			&[],
			|_| unreachable!(),
		)
		.unwrap()
	}

	#[test]
	fn scripts_changes_are_benign_and_dependency_bumps_are_precise() {
		let i = analyze(manifest(
			r#"{"scripts":{"a":"1"},"dependencies":{"x":"1","y":"1"}}"#,
			r#"{"scripts":{"a":"2"},"dependencies":{"x":"2","y":"1"}}"#,
		));
		assert_eq!((i.run_all, i.packages), (None, vec!["x".to_owned()]));
	}

	#[test]
	fn test_scripts_run_everything() {
		for script in ["test", "pretest", "postinstall", "install"] {
			let i = analyze(manifest(
				r#"{"scripts":{}}"#,
				&format!(r#"{{"scripts":{{"{script}":"x"}}}}"#),
			));
			assert_eq!(i.run_all, Some(format!("package.json script '{script}'")));
		}
	}

	#[test]
	fn metadata_and_ignored_fields_are_not_read_by_code() {
		let changed = |before: &str, after: &str| analyze(manifest(before, after)).package_json;
		assert!(!changed(
			r#"{"description":"a","build":"1","version":"1"}"#,
			r#"{"description":"b","build":"2","version":"1"}"#
		));
		assert!(changed(r#"{"version":"1"}"#, r#"{"version":"2"}"#));
	}

	#[test]
	fn lockfile_changes_propagate_to_dependents() {
		let before = r#"{"packages":{"":{},"node_modules/pty":{"version":"1","dependencies":{"addon":"^1"}},"node_modules/addon":{"version":"1"},"node_modules/other":{"version":"1"}}}"#;
		let after = r#"{"packages":{"":{},"node_modules/pty":{"version":"1","dependencies":{"addon":"^1"}},"node_modules/addon":{"version":"2"},"node_modules/other":{"version":"1"}}}"#;
		let affected = |package_json: bool| {
			let mut files = lockfile(before, after);
			// A bump usually changes package.json too.
			if package_json {
				files.before = Some(r#"{"dependencies":{"addon":"^1"}}"#.into());
				files.after = Some(r#"{"dependencies":{"addon":"^2"}}"#.into());
			}
			analyze(files).packages
		};
		let expected = vec!["addon".to_owned(), "pty".to_owned()];
		assert_eq!(
			(affected(false), affected(true)),
			(expected.clone(), expected)
		);
	}

	#[test]
	fn install_script_changes_propagate_to_dependents_of_the_unchanged_lockfile() {
		let lockfile = r#"{"packages":{"":{},"node_modules/ws":{"version":"8","peerDependencies":{"bufferutil":"^4"}},"node_modules/bufferutil":{"version":"4"},"node_modules/other":{"version":"1"}}}"#;
		let mut files = manifest(
			r#"{"allowScripts":{"bufferutil@4.1.0":true}}"#,
			r#"{"allowScripts":{"bufferutil@4.1.0":false}}"#,
		);
		files.lock_after = Some(lockfile.into());
		let i = analyze(files);
		assert_eq!(i.packages, vec!["bufferutil".to_owned(), "ws".to_owned()]);
	}

	#[test]
	fn declaring_an_installed_dependency_does_not_affect_its_dependents() {
		// mocha already installs js-yaml: declaring it changes neither package.
		let lockfile = r#"{"packages":{"":{},"node_modules/mocha":{"version":"1","dependencies":{"js-yaml":"^4"}},"node_modules/js-yaml":{"version":"4"}}}"#;
		let mut files = manifest(
			r#"{"devDependencies":{}}"#,
			r#"{"devDependencies":{"js-yaml":"^4"}}"#,
		);
		files.lock_after = Some(lockfile.into());
		let i = analyze(files);
		assert_eq!((i.run_all, i.packages), (None, vec!["js-yaml".to_owned()]));
	}

	#[test]
	fn packages_of_files_every_test_depends_on_run_everything() {
		let before = r#"{"packages":{"":{},"node_modules/server":{"version":"1","dependencies":{"mime":"^1"}},"node_modules/mime":{"version":"1"}}}"#;
		let after = r#"{"packages":{"":{},"node_modules/server":{"version":"1","dependencies":{"mime":"^1"}},"node_modules/mime":{"version":"2"}}}"#;
		let snapshot = RunnerSnapshot {
			roots: vec![RunnerRoot {
				path: "test/runner.js".into(),
				group: "test runner".into(),
				scope: Scope::All,
			}],
			..Default::default()
		};
		let i = DepImpact::analyze(for_tests(), lockfile(before, after), snapshot, &[], |_| {
			Ok(vec!["server".into()])
		})
		.unwrap();
		assert_eq!(
			(i.run_all.as_deref(), i.run_all_integration),
			(Some("test runner package 'server' (test/runner.js)"), None)
		);
	}

	#[test]
	fn packages_of_files_every_integration_test_depends_on_run_every_integration_test() {
		let before = r#"{"packages":{"":{},"node_modules/launcher":{"version":"1"}}}"#;
		let after = r#"{"packages":{"":{},"node_modules/launcher":{"version":"2"}}}"#;
		let snapshot = RunnerSnapshot {
			roots: vec![RunnerRoot {
				path: "scripts/integration.ts".into(),
				group: "integration test runner".into(),
				scope: Scope::Integration,
			}],
			..Default::default()
		};
		let i = DepImpact::analyze(for_tests(), lockfile(before, after), snapshot, &[], |_| {
			Ok(vec!["launcher".into()])
		})
		.unwrap();
		assert_eq!(
			(i.run_all, i.run_all_integration.as_deref()),
			(
				None,
				Some("integration test runner package 'launcher' (scripts/integration.ts)")
			)
		);
	}

	#[test]
	fn toolchain_bumps_run_everything() {
		let i = analyze(manifest(
			r#"{"devDependencies":{"mocha":"1"}}"#,
			r#"{"devDependencies":{"mocha":"2"}}"#,
		));
		assert!(i.run_all.is_some());
	}
}
