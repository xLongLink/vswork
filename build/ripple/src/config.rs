/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! Repository configuration. The engine only knows TypeScript, JavaScript and npm; everything it
//! knows about a particular repository (where the modules and tests are, which files every test
//! depends on, which of the repository's own functions are pure) comes from a JSONC file such as
//! `vscode.jsonc`.

use std::collections::HashSet;
use std::path::Path;
use std::sync::Mutex;

use anyhow::{Context, Result};
use serde::Deserialize;

use crate::worker::Worker;

/// What a repository file is to the engine.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, serde::Serialize)]
pub enum Role {
	/// Not analyzed: a single opaque node.
	#[default]
	Asset,
	Module,
	UnitTest,
	IntegrationTest,
}

impl Role {
	pub fn is_module(self) -> bool {
		self != Role::Asset
	}

	pub fn is_test(self) -> bool {
		matches!(self, Role::UnitTest | Role::IntegrationTest)
	}
}

/// The tests that a change to a file outside the module graph runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
	/// Every unit and integration test (`runEverything`).
	All,
	/// Every integration test (`runEveryIntegrationTest`).
	Integration,
}

#[derive(Clone, Deserialize)]
pub struct Classification {
	pub role: Role,
	pub runner: bool,
	pub all: Option<String>,
	pub integration: Option<String>,
	pub excluded: bool,
}

impl Classification {
	pub fn trigger(&self) -> Option<(&str, Scope)> {
		self.all
			.as_deref()
			.map(|reason| (reason, Scope::All))
			.or_else(|| {
				self.integration
					.as_deref()
					.map(|reason| (reason, Scope::Integration))
			})
	}
}

pub struct Config {
	classifier: Mutex<Worker>,
	pub settings: Settings,
}

#[derive(Deserialize, serde::Serialize)]
pub struct CallPolicy {
	pub functions: HashSet<String>,
	pub objects: HashSet<String>,
	pub mutators: HashSet<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
	/// Path aliases as (prefix, replacement), longest prefix first.
	aliases: Vec<(String, String)>,
	/// npm packages that build or run every test.
	pub toolchain: HashSet<String>,
	/// npm scripts that install, build or run the tests.
	pub test_scripts: HashSet<String>,
	/// `package.json` fields that no test reads.
	pub ignored_fields: HashSet<String>,
	/// Globals injected by the test runners, as (name, file).
	pub injected_globals: Vec<(String, String)>,
	pub pure: CallPolicy,
	/// Methods called without their name at the call site.
	pub implicit_methods: Vec<String>,
	module_loaders: HashSet<String>,
}

impl Config {
	pub fn worker() -> Result<Worker> {
		Worker::start(
			concat!(
				include_str!("../cli.ts"),
				"\n",
				include_str!("../classify.ts"),
				"\n",
				include_str!("../planOutput.ts"),
				"\n",
				include_str!("../runner.ts"),
				"\nawait serve(dispatch, { preparePlan, affectedReport }, runnerParser, scanModules);"
			),
			&[
				("RIPPLE_PARSER", include_str!("../runnerPlugin.ts")),
				("RIPPLE_MODULES", include_str!("../modulePlugin.ts")),
				("RIPPLE_FACTS", include_str!("../facts.ts")),
			],
		)
	}

	pub fn load(path: &Path, classifier: Worker) -> Result<Self> {
		let text = std::fs::read_to_string(path)
			.with_context(|| format!("cannot read the configuration {}", path.display()))?;
		Self::configure(classifier, &text)
			.with_context(|| format!("invalid configuration {}", path.display()))
	}

	#[cfg(test)]
	pub fn parse(text: &str) -> Result<Self> {
		Self::configure(Self::worker()?, text)
	}

	fn configure(mut classifier: Worker, text: &str) -> Result<Self> {
		let reply: Result<Settings, (String, Option<String>)> = classifier.request(text)?;
		let settings = reply.map_err(|(message, cause)| match cause {
			Some(detail) => anyhow::Error::msg(detail).context(message),
			None => anyhow::Error::msg(message),
		})?;
		Ok(Self {
			classifier: Mutex::new(classifier),
			settings,
		})
	}

	pub fn session(&self) -> Result<std::sync::MutexGuard<'_, Worker>> {
		self.classifier
			.lock()
			.map_err(|_| anyhow::anyhow!("classifier lock poisoned"))
	}

	pub fn classify(&self, paths: &[&str]) -> Result<Vec<Classification>> {
		let mut worker = self.session()?;
		let mut results = Vec::with_capacity(paths.len());
		for batch in paths.chunks(1024) {
			let classes: Vec<Classification> = worker.request(batch)?;
			anyhow::ensure!(
				classes.len() == batch.len(),
				"incomplete path classification"
			);
			results.extend(classes);
		}
		Ok(results)
	}

	/// Path aliases in resolution order, longest prefix first.
	pub fn aliases(&self) -> &[(String, String)] {
		&self.settings.aliases
	}

	pub fn has_alias(&self, s: &str) -> bool {
		self.settings
			.aliases
			.iter()
			.any(|(prefix, _)| s.starts_with(prefix.as_str()))
	}

	/// Whether calls of a function load the module or package that their first argument names.
	pub fn is_module_loader(&self, name: &str) -> bool {
		self.settings.module_loaders.contains(name)
	}

	pub fn is_injected_global(&self, name: &str) -> bool {
		self.settings
			.injected_globals
			.iter()
			.any(|(n, _)| n == name)
	}
}

/// A small configuration for the engine's own tests.
#[cfg(test)]
pub fn for_tests() -> &'static Config {
	static CONFIG: std::sync::LazyLock<Config> = std::sync::LazyLock::new(|| {
		Config::parse(
			r#"{
				"modules": ["src/**/*.ts"],
				"pathAliases": { "lib/": "src/lib/" },
				"tests": { "unit": ["src/**/test/**/*.test.ts"], "integration": ["src/**/*.integrationTest.ts"], "runners": ["test/**/*.js"] },
				"runEverything": { "test runner": ["test/**", "!test/**/*.md"] },
				"runEveryIntegrationTest": { "integration test runner": ["scripts/integration.*", "test/**/*.integration.js"] },
				"packages": { "toolchain": ["mocha"], "testScripts": ["install", "test"], "ignoredFields": ["build"] },
				"injectedGlobals": { "_PACKAGE": "package.json", "_PRODUCT": "product.json" },
				"pure": { "functions": ["localize"], "objects": ["URI"] },
				"implicitMethods": ["dispose"],
				"moduleLoaders": ["loadModule"],
			}"#,
		)
		.unwrap()
	});
	&CONFIG
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn jsonc_preserves_literal_comment_markers_and_alias_order() {
		let config = Config::parse(
			r#"{
				// A comment
				"modules": ["src/**/*.ts",], /* block */
				"pathAliases": {"lib/": "src/", "lib/sub/": "//not a comment/*",},
			}"#,
		)
		.unwrap();
		assert_eq!(
			config.aliases()[0],
			("lib/sub/".into(), "//not a comment/*".into())
		);
		assert_eq!(
			config.classify(&["src/a.ts"]).unwrap()[0].role,
			Role::Module
		);
	}

	#[test]
	fn globs_match_within_segments_and_exclusions_win() {
		let config = for_tests();
		let roles: Vec<Role> = config
			.classify(&[
				"src/a.ts",
				"src/lib/a.d.ts",
				"src/lib/a.tsx",
				"src/lib/test/a.test.ts",
				"src/lib/test/node/a.test.ts",
				"src/lib/a.test.ts",
				"src/lib/a.integrationTest.ts",
				"other/a.ts",
			])
			.unwrap()
			.iter()
			.map(|c| c.role)
			.collect();
		assert_eq!(
			roles,
			vec![
				Role::Module,
				Role::Asset,
				Role::Asset,
				Role::UnitTest,
				Role::UnitTest,
				Role::Module,
				Role::IntegrationTest,
				Role::Asset
			]
		);
		let files = config
			.classify(&["test/unit/index.js", "test/README.md", "src/test/a.ts"])
			.unwrap();
		assert_eq!(files[0].all.as_deref(), Some("test runner"));
		assert!(files[1].all.is_none() && files[1].excluded);
		assert!(files[2].all.is_none() && !files[2].excluded);
		assert!(config.has_alias("lib/a.js"));
		assert!(!config.has_alias("library/a.js"));
	}

	#[test]
	fn run_everything_groups_take_precedence_over_integration_groups() {
		let config = for_tests();
		let files = config
			.classify(&[
				"scripts/integration.sh",
				"test/unit/index.js",
				"test/a.integration.js",
				"scripts/unit.sh",
			])
			.unwrap();
		assert_eq!(
			files
				.iter()
				.map(Classification::trigger)
				.collect::<Vec<_>>(),
			[
				Some(("integration test runner", Scope::Integration)),
				Some(("test runner", Scope::All)),
				Some(("test runner", Scope::All)),
				None
			]
		);
		assert_eq!(
			files[2].integration.as_deref(),
			Some("integration test runner")
		);
	}

	#[test]
	fn classification_preserves_byte_wildcards_and_unit_priority() {
		let config = Config::parse(
			r#"{
			"modules": ["src/**/*.{ts,mts,cts}", "!src/vendor/**"],
			"tests": {"unit": ["src/??.ts"], "integration": ["src/**"], "runners": ["src/vendor/**"]}
		}"#,
		)
		.unwrap();
		let files = config
			.classify(&[
				"src/\u{e9}.ts",
				"src/a.ts",
				"src/a.d.mts",
				"src/a.d.cts",
				"src/vendor/a.ts",
			])
			.unwrap();
		assert_eq!(files[0].role, Role::UnitTest);
		assert_eq!(files[1].role, Role::IntegrationTest);
		assert!(files[2..].iter().all(|file| file.role == Role::Asset));
		assert!(files[4].runner);
	}

	#[test]
	fn unknown_fields_are_errors() {
		assert!(Config::parse(r#"{ "modules": [], "module": [] }"#).is_err());
		assert!(Config::parse(r#"{ "modules": [], "pure": { "function": [] } }"#).is_err());
	}

	#[test]
	fn repository_configuration_is_valid() {
		Config::parse(include_str!("../vscode.jsonc")).unwrap();
	}
}
