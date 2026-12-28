/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExportTarget, Heritage, Origin, Reference } from './graph.ts';

interface Syntax {
	aliases: string[];
	types: [string, Origin[]][];
	classes: [number, Origin[], [Origin, Reference | null] | null][];
	segments: string[];
	gates: [number, string][];
	uses: [number, string][];
	decls: { key: string; refs?: Reference[]; members?: [string, number][]; children?: number[]; pinned: boolean }[];
	specs: string[];
	bindings: { spec: number; imported: 'Namespace' | 'Default' | { Named: string } }[];
	references: [number, { Locals?: number[]; Binding?: number }, string | null][];
	exported_bindings: number[];
	pending_imports: [number, number[]][];
	exports: [string, ExportTarget][];
	stars: number[];
	escaping: boolean[];
	calls: number[][];
	load_calls: [number, number[] | null][];
	mutated_by: number[][];
	writes: [number, number][];
	state_reads: [number, number, number[]][];
	starts: number[];
	order_pos: number[];
	statements: [number, number][];
	enums: [number, number | null][];
	sizes: number[];
}

const bytes = (s: string) => Buffer.from(s);
const hash = (data: Uint8Array) => Bun.hash.xxHash3(data);
const nameId = (name: string) => hash(bytes(name)) | 1n;
const byId = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

function littleEndian(value: bigint) {
	const data = Buffer.allocUnsafe(8);
	data.writeBigUInt64LE(value);
	return data;
}

// Match the ordering of the semantic frontend, including UTF-8 byte ordering.
function compare(a: string, b: string) {
	return a === b ? 0 : bytes(a).compare(bytes(b));
}

function compareRefs(a: Reference, b: Reference) {
	if (a.Local !== undefined) {
		return b.Local !== undefined ? a.Local - b.Local : -1;
	}
	if (b.Local !== undefined) {
		return 1;
	}
	if (a.Import !== undefined) {
		if (b.Import === undefined) {
			return -1;
		}
		const x = a.Import;
		const y = b.Import;
		return x.binding - y.binding || (x.member === y.member ? 0 : x.member === null ? -1 : y.member === null ? 1 : compare(x.member, y.member));
	}
	if (b.Import !== undefined) {
		return 1;
	}
	if (a.All !== undefined) {
		return b.All !== undefined ? a.All - b.All : -1;
	}
	return b.Global !== undefined ? compare(a.Global!, b.Global) : 1;
}

function effects(s: Syntax, refs: Reference[][]) {
	const { escaping, calls, load_calls, decls, writes, order_pos } = s;
	const callers: number[][] = decls.map(() => []);
	const stack: number[] = [];
	for (const [i, callees] of calls.entries()) {
		if (escaping[i]) {
			stack.push(i);
		}
		for (const t of callees) {
			callers[t].push(i);
		}
	}
	while (stack.length) {
		for (const caller of callers[stack.pop()!]) {
			if (!escaping[caller]) {
				escaping[caller] = true;
				stack.push(caller);
			}
		}
	}
	let global = false;
	for (const [owner, callees] of load_calls) {
		if (!callees || callees.some(t => escaping[t])) {
			global = true;
			if (owner) {
				decls[owner].pinned = true;
			}
		}
		const seen = new Set(callees);
		for (const d of seen) {
			for (const state of s.mutated_by[d]) {
				if (state !== owner) {
					writes.push([state, owner]);
				}
			}
			for (const t of calls[d]) {
				seen.add(t);
			}
		}
	}
	const written = new Set<number>();
	for (const [state, writer] of writes) {
		written.add(state);
		if (writer) {
			order_pos[writer] = Math.min(order_pos[writer], s.starts[writer]);
		}
		for (const target of [state, ...(decls[state].children ?? [])]) {
			if (target !== writer) {
				refs[target].push({ Local: writer });
			}
		}
	}
	for (const [d, pos, locals] of s.state_reads) {
		if (d && locals.some(t => written.has(t) || decls[t].children?.some(c => written.has(c)))) {
			order_pos[d] = Math.min(order_pos[d], pos);
		}
	}
	return global;
}

function heritage(s: Syntax) {
	function resolve(origin: Origin): Origin {
		if (origin !== 'External' && origin.Import) {
			const path = s.specs[origin.Import.spec];
			if (!path.startsWith('.') && !s.aliases.some(prefix => path.startsWith(prefix))) {
				return 'External';
			}
		}
		return origin;
	}
	const types = new Map<string, Origin[]>();
	for (const [name, origins] of s.types) {
		const merged = types.get(name) ?? [];
		for (const origin of origins) {
			merged.push(resolve(origin));
		}
		types.set(name, merged);
	}
	const classes = s.classes.map(([d, interfaces, parent]) => {
		const seen = new Set<string>();
		const result: Heritage[] = [];
		function visit(origin: Origin) {
			if (origin === 'External') {
				result.push(origin);
			} else if (origin.Import) {
				result.push({ Interface: origin.Import });
			} else if (origin.Local !== undefined && !seen.has(origin.Local)) {
				seen.add(origin.Local);
				types.get(origin.Local)?.forEach(visit);
			}
		}
		for (const origin of interfaces) {
			visit(resolve(origin));
		}
		if (parent) {
			const [origin, ref] = parent;
			result.push(!ref || resolve(origin) === 'External' ? 'External' : { Super: ref });
		}
		return [d, result];
	});
	return { types: [...types].sort(([a], [b]) => compare(a, b)), classes };
}

function extract(s: Syntax, data: Buffer) {
	const { decls, bindings, specs } = s;
	const refs = decls.map(d => d.refs ?? []);
	const used = new Set(s.exported_bindings);
	for (const [src, target, member] of s.references) {
		if (target.Binding !== undefined) {
			used.add(target.Binding);
			refs[src].push({ Import: { binding: target.Binding, member } });
		} else {
			for (const local of target.Locals!) {
				const t = member === null ? local : (decls[local].members?.find(([n]) => n === member)?.[1] ?? local);
				if (t !== src) {
					refs[src].push({ Local: t });
				}
			}
		}
	}
	const imports = s.pending_imports.map(([spec, ids]) => [spec, ids.some(id => used.has(id))]);
	const global = effects(s, refs);
	const gates = decls.map(() => 0n);
	for (const [d, name] of s.gates) {
		gates[d] = nameId(name);
	}
	const uses = decls.map(() => new Set<bigint>());
	for (const [d, name] of s.uses) {
		uses[d].add(nameId(name));
	}

	let offset = 0;
	function take(size: number) {
		const start = offset;
		offset += size;
		return data.subarray(start, offset);
	}
	function imported(index: number) {
		const { spec, imported } = bindings[index];
		const name = imported === 'Default' ? '<default>' : imported === 'Namespace' ? '<namespace>' : imported.Named;
		return [specs[spec], name];
	}
	const hashes = s.sizes.map((size, d) => {
		const tokens = take(size);
		const parts = [tokens];
		const ordered = refs[d].sort(compareRefs);
		refs[d] = ordered.filter((r, i) => !i || compareRefs(ordered[i - 1], r) !== 0);
		for (const r of refs[d]) {
			if (r.Import !== undefined) {
				const [spec, name] = imported(r.Import.binding);
				parts.push(bytes(spec), Buffer.of(0xfe), bytes(name), Buffer.of(0xfe));
			} else if (r.All !== undefined) {
				parts.push(bytes(specs[r.All]), Buffer.of(0xfd));
			} else if (r.Global !== undefined) {
				parts.push(bytes(r.Global), Buffer.of(0xfc));
			}
		}
		return hash(parts.length === 1 ? tokens : Buffer.concat(parts));
	});
	for (const [d, previous] of s.enums) {
		hashes[d] = hash(Buffer.concat([littleEndian(hashes[d]), littleEndian(previous === null ? 0n : hashes[previous])]));
	}
	const order: [bigint, number][] = [];
	for (const [d, size] of s.statements) {
		if (!d) {
			order.push([hash(take(size)) ^ 1n, 0]);
		} else {
			const nodes = [d, ...(decls[d].children ?? [])].filter(n => s.order_pos[n] !== 0xffffffff);
			nodes.sort((a, b) => s.order_pos[a] - s.order_pos[b] || a - b);
			for (const n of nodes) {
				order.push([hash(bytes(decls[n].key)), n]);
			}
		}
	}
	if (offset !== data.length) {
		throw new Error('Invalid syntax frame');
	}
	// Include the binding of each export, even if its target declaration did not change.
	const exports = new Map<string, bigint>();
	for (const [name, target] of s.exports) {
		let value: string;
		if (target.Local !== undefined) {
			value = 'local:' + decls[target.Local].key;
		} else if (target.Binding !== undefined) {
			value = 'import:' + imported(target.Binding).join('\0');
		} else if (target.ReExport !== undefined) {
			value = 'reexport:' + specs[target.ReExport.spec] + '\0' + target.ReExport.name;
		} else {
			value = 'namespace:' + specs[target.Namespace!];
		}
		const previous = exports.get(name);
		exports.set(name, hash(previous === undefined ? bytes(value) : Buffer.concat([littleEndian(previous), bytes(value)])));
	}
	const star = s.stars.length ? hash(bytes(s.stars.map(i => specs[i] + '\0').join(''))) : null;
	const result = decls.map((decl, d) => [hashes[d], refs[d], gates[d], [...uses[d]].sort(byId), decl.pinned]);
	const segments = [...new Set(s.segments.map(nameId))].sort(byId);
	return { decls: result, order, imports, global, exports: [...exports], star, segments, ...heritage(s) };
}

if (import.meta.main) {
	const { rawJSON } = JSON as JSON & { rawJSON(value: string): unknown };
	// Length-prefixed JSON metadata followed by the lexer and syntax-tree bytes.
	let buffer = Buffer.alloc(65536);
	let length = 0;
	for await (const chunk of Bun.stdin.stream()) {
		if (length + chunk.length > buffer.length) {
			const next = Buffer.allocUnsafe(Math.max(length + chunk.length, buffer.length * 2));
			next.set(buffer.subarray(0, length));
			buffer = next;
		}
		buffer.set(chunk, length);
		length += chunk.length;
		if (length < 8 || length < buffer.readUInt32LE(0)) {
			continue;
		}
		const start = 8 + buffer.readUInt32LE(4);
		const input: Syntax | string[] | null = JSON.parse(buffer.toString('utf8', 8, start));
		const payload = buffer.subarray(start, length);
		const result = input === null ? hash(payload) : Array.isArray(input) ? input.map(nameId) : extract(input, payload);
		console.log(JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? rawJSON(v.toString()) : v)));
		length = 0;
	}
}
