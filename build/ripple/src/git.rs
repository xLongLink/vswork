/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! Client for the Bun repository and snapshot reader.

use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdout, Command, Stdio};

use anyhow::{Context, Result, bail};
use serde::Deserialize;
use serde_json::json;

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
	pub fn open(path: &str) -> Result<(Self, PathBuf)> {
		let mut child = Command::new("bun")
			.arg("--no-env-file")
			.arg(if cfg!(windows) {
				"--config=NUL"
			} else {
				"--config=/dev/null"
			})
			.args([
				"-e",
				concat!(
					include_str!("../git.ts"),
					"\n",
					include_str!("../replay.ts"),
					"\nawait serve(process.argv[1], replayReporter);"
				),
				"--",
			])
			.arg(path)
			.stdin(Stdio::piped())
			.stdout(Stdio::piped())
			.spawn()
			.context("failed to start Bun snapshot reader")?;
		let stdout =
			BufReader::with_capacity(1 << 20, child.stdout.take().context("missing Bun stdout")?);
		let mut snapshots = Self { child, stdout };
		let root = snapshots.reply()?;
		Ok((snapshots, root))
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
				errno: Option<i32>,
			}
			let failure = serde_json::from_str::<Failure>(&line)?;
			if let Some(errno) = failure.errno {
				return Err(std::io::Error::from_raw_os_error(errno.abs()).into());
			}
			bail!("{}", failure.error);
		}
		Ok(serde_json::from_str(&line)?)
	}

	pub fn tree(&mut self, rev: &str) -> Result<Vec<(String, String)>> {
		self.send(json!({"tree": rev}))?;
		self.reply()
	}

	pub fn blame_range(&mut self, after: &str, until: &str, test: &str) -> Result<(String, usize)> {
		self.send(json!({"history": {"after": after, "until": until}, "test": test}))?;
		self.reply()
	}

	pub fn next_changes(&mut self) -> Result<Vec<Change>> {
		self.send(json!({"next": true}))?;
		self.reply()
	}

	pub fn history_step(&mut self, step: serde_json::Value) -> Result<Option<String>> {
		self.send(json!({"step": step}))?;
		self.reply()
	}

	pub fn blame_summary(&mut self, elapsed_ms: u128) -> Result<String> {
		self.send(json!({"finish": elapsed_ms}))?;
		self.reply()
	}

	pub fn replay_range(
		&mut self,
		since: &str,
		until: &str,
		out: Option<&str>,
		hubs: bool,
	) -> Result<(String, usize)> {
		self.send(json!({"history": {"since": since, "until": until}, "out": out, "hubs": hubs}))?;
		self.reply()
	}

	pub fn replay_initial(&mut self, analyzed: usize, ms: u128) -> Result<String> {
		self.send(json!({"initial": {"analyzed": analyzed, "ms": ms}}))?;
		self.reply()
	}

	pub fn replay_summary(&mut self) -> Result<(String, Option<String>)> {
		self.send(json!({"finish": true}))?;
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
