/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdout, Command, Stdio};

use anyhow::{Context, Result, ensure};
use serde::Serialize;

pub struct Worker {
	child: Child,
	stdout: BufReader<ChildStdout>,
}

impl Worker {
	pub fn start(script: &str, env: &[(&str, &str)]) -> Result<Self> {
		let mut child = Command::new("bun")
			.arg("--no-env-file")
			.arg(if cfg!(windows) {
				"--config=NUL"
			} else {
				"--config=/dev/null"
			})
			.args(["-e", script])
			.envs(env.iter().copied())
			.stdin(Stdio::piped())
			.stdout(Stdio::piped())
			.spawn()
			.context("cannot start Bun analysis worker")?;
		let stdout = BufReader::new(child.stdout.take().context("missing analysis stdout")?);
		Ok(Self { child, stdout })
	}

	pub fn request<T: serde::de::DeserializeOwned>(&mut self, input: impl Serialize) -> Result<T> {
		let stdin = self
			.child
			.stdin
			.as_mut()
			.context("missing analysis stdin")?;
		let mut bytes = serde_json::to_vec(&input)?;
		bytes.push(b'\n');
		stdin.write_all(&bytes)?;
		drop(bytes);
		self.reply()
	}

	pub fn frame<T: serde::de::DeserializeOwned>(
		&mut self,
		input: impl Serialize,
		data: &[Vec<u8>],
	) -> Result<T> {
		let mut bytes = vec![0; 8];
		serde_json::to_writer(&mut bytes, &input)?;
		let header = u32::try_from(bytes.len() - 8)?;
		for part in data {
			bytes.extend_from_slice(part);
		}
		let size = u32::try_from(bytes.len())?;
		bytes[..4].copy_from_slice(&size.to_le_bytes());
		bytes[4..8].copy_from_slice(&header.to_le_bytes());
		self.child
			.stdin
			.as_mut()
			.context("missing analysis stdin")?
			.write_all(&bytes)?;
		self.reply()
	}

	pub fn reply<T: serde::de::DeserializeOwned>(&mut self) -> Result<T> {
		let mut line = String::new();
		ensure!(
			self.stdout.read_line(&mut line)? > 0,
			"Bun analysis worker closed unexpectedly"
		);
		Ok(serde_json::from_str(&line)?)
	}
}

impl Drop for Worker {
	fn drop(&mut self) {
		let _ = self.child.kill();
		let _ = self.child.wait();
	}
}
