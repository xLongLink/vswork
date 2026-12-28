/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! Repository configuration. The engine only knows TypeScript, JavaScript and npm; everything it
//! knows about a particular repository (where the modules and tests are, which files every test
//! depends on, which of the repository's own functions are pure) comes from a JSONC file such as
//! `vscode.jsonc`.

use std::collections::{BTreeMap, HashSet};
use std::path::Path;
use std::sync::Mutex;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

use crate::worker::Worker;

/// What a repository file is to the engine.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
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

/// The configuration file, see `vscode.jsonc` for the meaning of each field.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct File {
	modules: Vec<String>,
	#[serde(default)]
	path_aliases: BTreeMap<String, String>,
	#[serde(default)]
	tests: Tests,
	#[serde(default)]
	run_everything: BTreeMap<String, Vec<String>>,
	#[serde(default)]
	run_every_integration_test: BTreeMap<String, Vec<String>>,
	#[serde(default)]
	packages: Packages,
	#[serde(default)]
	injected_globals: BTreeMap<String, String>,
	#[serde(default)]
	pure: Pure,
	#[serde(default)]
	implicit_methods: Vec<String>,
	#[serde(default)]
	module_loaders: Vec<String>,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Tests {
	#[serde(default)]
	unit: Vec<String>,
	#[serde(default)]
	integration: Vec<String>,
	#[serde(default)]
	runners: Vec<String>,
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Packages {
	#[serde(default)]
	toolchain: Vec<String>,
	#[serde(default)]
	test_scripts: Vec<String>,
	#[serde(default)]
	ignored_fields: Vec<String>,
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct Pure {
	#[serde(default)]
	functions: Vec<String>,
	#[serde(default)]
	objects: Vec<String>,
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
	pure_functions: HashSet<String>,
	pure_objects: HashSet<String>,
	/// Methods called without their name at the call site.
	pub implicit_methods: Vec<String>,
	module_loaders: HashSet<String>,
}

impl Config {
	pub fn load(path: &Path) -> Result<Self> {
		let text = std::fs::read_to_string(path)
			.with_context(|| format!("cannot read the configuration {}", path.display()))?;
		Self::parse(&text).with_context(|| format!("invalid configuration {}", path.display()))
	}

	pub fn parse(text: &str) -> Result<Self> {
		let file: File = serde_json::from_str(&strip_jsonc(text))?;
		let mut aliases: Vec<(String, String)> = file.path_aliases.into_iter().collect();
		aliases.sort_by_key(|(prefix, _)| std::cmp::Reverse(prefix.len()));
		let mut classifier = Worker::start(include_str!("../classify.ts"), &[])?;
		let error: Option<(String, String)> = classifier.request(serde_json::json!({
			"modules": file.modules,
			"tests": file.tests,
			"runEverything": file.run_everything,
			"runEveryIntegrationTest": file.run_every_integration_test
		}))?;
		if let Some((message, cause)) = error {
			return Err(anyhow::Error::msg(cause).context(message));
		}
		Ok(Self {
			classifier: Mutex::new(classifier),
			aliases,
			toolchain: file.packages.toolchain.into_iter().collect(),
			test_scripts: file.packages.test_scripts.into_iter().collect(),
			ignored_fields: file.packages.ignored_fields.into_iter().collect(),
			injected_globals: file.injected_globals.into_iter().collect(),
			pure_functions: file.pure.functions.into_iter().collect(),
			pure_objects: file.pure.objects.into_iter().collect(),
			implicit_methods: file.implicit_methods,
			module_loaders: file.module_loaders.into_iter().collect(),
		})
	}

	pub fn classify(&self, paths: &[&str]) -> Result<Vec<Classification>> {
		let mut worker = self
			.classifier
			.lock()
			.map_err(|_| anyhow::anyhow!("classifier lock poisoned"))?;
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
		&self.aliases
	}

	pub fn has_alias(&self, s: &str) -> bool {
		self.aliases
			.iter()
			.any(|(prefix, _)| s.starts_with(prefix.as_str()))
	}

	pub fn is_pure_function(&self, name: &str) -> bool {
		self.pure_functions.contains(name)
	}

	pub fn is_pure_object(&self, name: &str) -> bool {
		self.pure_objects.contains(name)
	}

	/// Whether calls of a function load the module or package that their first argument names.
	pub fn is_module_loader(&self, name: &str) -> bool {
		self.module_loaders.contains(name)
	}

	pub fn is_injected_global(&self, name: &str) -> bool {
		self.injected_globals.iter().any(|(n, _)| n == name)
	}
}

/// Turns JSONC into JSON: removes comments and trailing commas, keeping line numbers.
fn strip_jsonc(text: &str) -> String {
	let mut out = String::with_capacity(text.len());
	// A comma that may turn out to be trailing, with the whitespace after it.
	let mut comma: Option<String> = None;
	let mut chars = text.chars().peekable();
	while let Some(c) = chars.next() {
		match c {
			'/' if chars.peek() == Some(&'/') => {
				while chars.next_if(|&n| n != '\n').is_some() {}
				continue;
			}
			'/' if chars.peek() == Some(&'*') => {
				chars.next();
				let mut previous = ' ';
				for n in chars.by_ref() {
					if previous == '*' && n == '/' {
						break;
					}
					if n == '\n' {
						comma.as_mut().unwrap_or(&mut out).push('\n');
					}
					previous = n;
				}
				continue;
			}
			c if c.is_whitespace() => {
				comma.as_mut().unwrap_or(&mut out).push(c);
				continue;
			}
			_ => {}
		}
		if let Some(pending) = comma.take() {
			let trailing = c == '}' || c == ']';
			out.push_str(if trailing { &pending[1..] } else { &pending });
		}
		match c {
			',' => comma = Some(",".to_owned()),
			'"' => {
				out.push(c);
				while let Some(n) = chars.next() {
					out.push(n);
					if n == '\\' {
						out.extend(chars.next());
					} else if n == '"' {
						break;
					}
				}
			}
			_ => out.push(c),
		}
	}
	out.extend(comma);
	out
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
	fn jsonc_comments_and_trailing_commas_are_removed() {
		let text = "{\n\t// a comment\n\t\"a\": \"// not a comment\", /* a\nblock */ \"b\": [1, 2,],\n\t\"c\": \"\\\"/*\",\n}\n";
		let json = strip_jsonc(text);
		assert_eq!(json.lines().count(), text.lines().count());
		assert_eq!(
			serde_json::from_str::<serde_json::Value>(&json).unwrap(),
			serde_json::json!({ "a": "// not a comment", "b": [1, 2], "c": "\"/*" })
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
