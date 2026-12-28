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

#[derive(Deserialize)]
pub struct Update {
	pub changes: Vec<Change>,
	pub fresh: Vec<(String, String)>,
	pub order: Vec<(bool, usize, usize)>,
}

#[derive(Deserialize)]
pub enum Action {
	Blame(Update, String),
	Replay(Update, bool),
	Print(String),
	Exit(u8),
}

#[derive(Deserialize)]
pub struct Analysis {
	pub indices: Vec<usize>,
	pub missing: Vec<usize>,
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
		let result = serde_json::from_str(&line);
		if result.is_err() && line.starts_with('{') {
			#[derive(Deserialize)]
			struct Failure {
				error: String,
				errno: Option<i32>,
			}
			if let Ok(failure) = serde_json::from_str::<Failure>(&line) {
				if let Some(errno) = failure.errno {
					return Err(std::io::Error::from_raw_os_error(errno.abs()).into());
				}
				bail!("{}", failure.error);
			}
		}
		Ok(result?)
	}

	pub fn tree(&mut self, rev: &str) -> Result<Vec<(String, String)>> {
		self.send(json!({"tree": rev}))?;
		self.reply()
	}

	pub fn start_history(&mut self, options: serde_json::Value) -> Result<Vec<(String, String)>> {
		self.send(json!({"history": options}))?;
		self.reply()
	}

	pub fn resume(&mut self, result: serde_json::Value) -> Result<Action> {
		self.send(json!({"result": result}))?;
		self.reply()
	}

	pub fn changes(&mut self, base: &str, head: &str) -> Result<Vec<Change>> {
		self.send(json!({"base": base, "head": head}))?;
		self.reply()
	}

	pub fn analysis(&mut self, ids: &[&str]) -> Result<Analysis> {
		self.send(json!({"analyze": ids}))?;
		self.reply()
	}

	pub fn next_blob(&mut self) -> Result<Vec<u8>> {
		let mut data = vec![0; self.reply::<usize>()?];
		self.stdout.read_exact(&mut data)?;
		Ok(data)
	}

	pub fn text(&mut self, oid: &str) -> Result<String> {
		self.send(json!({"blobs": [oid]}))?;
		Ok(String::from_utf8(self.next_blob()?)?)
	}
}

impl Drop for Snapshots {
	fn drop(&mut self) {
		let _ = self.child.kill();
		let _ = self.child.wait();
	}
}
