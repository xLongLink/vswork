/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! Repository discovery, history and the Bun snapshot reader.

use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, Stdio};

use anyhow::{Context, Result, bail};
use serde::Deserialize;
use serde_json::json;

pub fn git(repo: &Path, args: &[&str]) -> Result<String> {
	let out = Command::new("git")
		.arg("-C")
		.arg(repo)
		.args(args)
		.output()
		.context("failed to run git")?;
	if !out.status.success() {
		bail!(
			"git {} failed: {}",
			args.join(" "),
			String::from_utf8_lossy(&out.stderr)
		);
	}
	Ok(String::from_utf8(out.stdout)?)
}

#[derive(Debug, Clone, Deserialize)]
pub struct Change {
	pub path: String,
	/// `None` when the file was added.
	pub old: Option<String>,
	/// `None` when the file was deleted.
	pub new: Option<String>,
}

pub struct Snapshots {
	child: Child,
	stdout: BufReader<ChildStdout>,
}

impl Snapshots {
	pub fn new(repo: &Path) -> Result<Self> {
		let mut child = Command::new("bun")
			.arg("--no-env-file")
			.arg(if cfg!(windows) {
				"--config=NUL"
			} else {
				"--config=/dev/null"
			})
			.args(["-e", include_str!("../git.ts"), "--"])
			.arg(repo)
			.stdin(Stdio::piped())
			.stdout(Stdio::piped())
			.spawn()
			.context("failed to start Bun snapshot reader")?;
		let stdout =
			BufReader::with_capacity(1 << 20, child.stdout.take().context("missing Bun stdout")?);
		Ok(Self { child, stdout })
	}

	fn send(&mut self, request: serde_json::Value) -> Result<()> {
		writeln!(
			self.child.stdin.as_mut().context("missing Bun stdin")?,
			"{}",
			serde_json::to_string(&request)?
		)?;
		Ok(())
	}

	fn reply<T: serde::de::DeserializeOwned>(&mut self) -> Result<T> {
		let mut line = String::new();
		if self.stdout.read_line(&mut line)? == 0 {
			bail!("Bun snapshot reader closed unexpectedly");
		}
		if line.starts_with('{') {
			#[derive(Deserialize)]
			struct Failure {
				error: String,
			}
			bail!("{}", serde_json::from_str::<Failure>(&line)?.error);
		}
		Ok(serde_json::from_str(&line)?)
	}

	pub fn tree(&mut self, rev: &str) -> Result<Vec<(String, String)>> {
		self.send(json!({"tree": rev}))?;
		self.reply()
	}

	pub fn changes(&mut self, base: &str, head: &str) -> Result<Vec<Change>> {
		self.send(json!({"base": base, "head": head}))?;
		self.reply()
	}

	pub fn request_blobs(&mut self, ids: &[&str]) -> Result<()> {
		self.send(json!({"blobs": ids}))
	}

	pub fn next_blob(&mut self) -> Result<Vec<u8>> {
		let mut data = vec![0; self.reply::<usize>()?];
		self.stdout.read_exact(&mut data)?;
		Ok(data)
	}

	pub fn text(&mut self, oid: &str) -> Result<String> {
		self.request_blobs(&[oid])?;
		Ok(String::from_utf8(self.next_blob()?)?)
	}
}

impl Drop for Snapshots {
	fn drop(&mut self) {
		let _ = self.child.kill();
		let _ = self.child.wait();
	}
}

/// Resolves the repository root containing `path`.
pub fn repo_root(path: &Path) -> Result<PathBuf> {
	Ok(PathBuf::from(
		git(path, &["rev-parse", "--show-toplevel"])?.trim(),
	))
}
