/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

async function git(repo: string, args: string[], stdin?: Buffer) {
	const child = Bun.spawn(['git', '-C', repo, ...args], { stdin: stdin ?? 'ignore', stdout: 'pipe', stderr: 'pipe' });
	const [status, bytes, stderr] = await Promise.all([child.exited, Bun.readableStreamToArrayBuffer(child.stdout), Bun.readableStreamToText(child.stderr)]);
	if (status !== 0) {
		throw new Error(`git ${args.join(' ')} failed: ${stderr}`);
	}
	return Buffer.from(bytes);
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export async function tree(repo: string, revision: string) {
	if (revision.startsWith('-')) {
		throw new Error(`invalid revision: ${revision}`);
	}
	const data = await git(repo, ['ls-tree', '-r', '-z', '--full-tree', revision, '--']);
	const entries: [string, string][] = [];
	for (const record of utf8.decode(data).split('\0')) {
		const tab = record.indexOf('\t');
		const [, kind, oid] = record.slice(0, tab).split(' ');
		if (tab >= 0 && kind === 'blob' && oid) {
			entries.push([record.slice(tab + 1), oid]);
		}
	}
	return entries;
}

export async function changes(repo: string, base: string, head: string) {
	if (base.startsWith('-') || head.startsWith('-')) {
		throw new Error(`invalid revision: ${base.startsWith('-') ? base : head}`);
	}
	const data = await git(repo, ['diff-tree', '-r', '-z', '--no-renames', '--no-commit-id', base, head]);
	const fields = utf8.decode(data).split('\0');
	const result = [];
	for (let i = 0; i + 1 < fields.length; i += 2) {
		const [before, after, old, next] = fields[i].slice(1).split(' ');
		if (before !== '160000' && after !== '160000') {
			result.push({ path: fields[i + 1], old: /^0+$/.test(old) ? null : old, new: /^0+$/.test(next) ? null : next });
		}
	}
	return result;
}

async function batch(repo: string, ids: string[]) {
	const data = await git(repo, ['cat-file', '--batch', '--buffer'], Buffer.from(ids.join('\n') + '\n'));
	let offset = 0;
	return ids.map(id => {
		const end = data.indexOf(10, offset);
		const header = data.toString('utf8', offset, end);
		const [oid, type, length] = header.split(' ');
		if (end < 0 || type !== 'blob') {
			throw new Error(`${id} is not a blob: ${header.trim()}`);
		}
		const size = Number(length);
		offset = end + 1 + size;
		if (oid !== id || !Number.isSafeInteger(size) || size < 0 || data[offset] !== 10) {
			throw new Error(`invalid git cat-file response for ${id}`);
		}
		const blob = data.subarray(end + 1, offset);
		offset++;
		return blob;
	});
}

export async function* blobs(repo: string, ids: string[]) {
	const chunk = 256;
	const pending = [];
	for (let i = 0; i < ids.length || pending.length;) {
		// Keep a bounded window in flight while the analyzer consumes earlier batches.
		while (pending.length < 6 && i < ids.length) {
			pending.push(Promise.allSettled([batch(repo, ids.slice(i, i + chunk))]));
			i += chunk;
		}
		const [result] = await pending.shift()!;
		if (result.status === 'rejected') {
			throw result.reason;
		}
		yield result.value;
	}
}

if (import.meta.main) {
	const repo = process.argv[1];
	const out = Bun.stdout.writer();
	for await (const line of console) {
		if (!line) {
			break;
		}
		try {
			const request = JSON.parse(line);
			if (request.blobs) {
				for await (const group of blobs(repo, request.blobs)) {
					for (const data of group) {
						out.write(`${data.length}\n`);
						out.write(data);
					}
					await out.flush();
				}
			} else {
				const result = request.tree !== undefined ? await tree(repo, request.tree) : await changes(repo, request.base, request.head);
				out.write(JSON.stringify(result) + '\n');
				await out.flush();
			}
		} catch (error) {
			out.write(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }) + '\n');
			await out.flush();
		}
	}
}
