/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExportTarget, Heritage, Origin, Reference } from './graph.ts';

interface ScopeInput {
	statements: [start: number, end: number, owner: 'Skip' | 'Init' | 'ExportList' | { Decl: number }][];
	members: [
		start: number,
		end: number,
		decl: number,
		kind: 'Enum' | 'Object' | 'Namespace' | 'Static' | 'Instance',
		ordered: boolean,
		initialized: boolean
	][];
	declarations: ({ Root: string[]; Member?: never } | { Member: [parent: number, name: string, instance: boolean]; Root?: never })[];
	symbols: [name: string | null, binding: number | null, positions: number[], references: [position: number, member: string | null][]][];
	receivers: [position: number, property: string | null][];
	local_exports: [string, string][];
	exports: [string, ExportTarget][];
}

interface Syntax {
	declarations?: never;
	aliases: string[];
	types: [string, Origin[]][];
	classes: [number, Origin[], [Origin, Reference | null] | null][];
	segments: string[];
	uses: [number, string][];
	decls: [pinned: boolean, refs: Reference[]][];
	specs: string[];
	bindings: { spec: number; imported: 'Namespace' | 'Default' | { Named: string } }[];
	pending_imports: [number, number[]][];
	stars: number[];
	escaping: boolean[];
	calls: number[][];
	load_calls: [number, number[] | null][];
	mutated_by: number[][];
	writes: [number, number][];
	state_reads: [number, number, number[]][];
	order_pos: number[];
	source_size: number;
	node_offset: number;
	excluded: [number, number][];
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

function effects(s: Syntax, refs: Reference[][], children: number[][], starts: number[]) {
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
				decls[owner][0] = true;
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
			order_pos[writer] = Math.min(order_pos[writer], starts[writer]);
		}
		for (const target of [state, ...children[state]]) {
			if (target !== writer) {
				refs[target].push({ Local: writer });
			}
		}
	}
	for (const [d, pos, locals] of s.state_reads) {
		if (d && locals.some(t => written.has(t) || children[t].some(c => written.has(c)))) {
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

function uniqueKey(counts: Map<string, number>, name: string) {
	const count = counts.get(name) ?? 0;
	counts.set(name, count + 1);
	return count ? `${name}#${count}` : name;
}

function ownership({ statements, members, declarations }: ScopeInput) {
	const starts = declarations.map(() => 0);
	const boundaries: number[] = [];
	const receivers = new Set<number>();
	const ordered = new Set<number>();
	const enums: [number, number | null][] = [];
	const runtime: [start: number, declaration: number][] = [];
	for (const [start, end, owner] of statements) {
		boundaries.push(start, end);
		if (typeof owner === 'object') {
			starts[owner.Decl] = start;
			runtime.push([start, owner.Decl]);
		} else if (owner === 'Init') {
			runtime.push([start, 0]);
		}
	}
	let previous: number | null = null;
	members.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
	for (const [start, end, d, kind, trackOrder, initialized] of members) {
		boundaries.push(start, end);
		starts[d] = start;
		if (trackOrder) {
			ordered.add(d);
		}
		if (kind === 'Object' || kind === 'Static') {
			receivers.add(d);
		}
		if (kind === 'Enum' && !initialized) {
			enums.push([d, previous]);
		}
		previous = kind === 'Enum' ? d : null;
	}
	// Effects use the enclosing statement at load time and the member for deferred calls.
	const ranges: [start: number, statement: number | null, node: number | null][] = [];
	const exportRanges = new Set<number>();
	let i = -1;
	let j = -1;
	for (const pos of boundaries.sort((a, b) => a - b)) {
		if (ranges.at(-1)?.[0] === pos) {
			continue;
		}
		while (i + 1 < statements.length && statements[i + 1][0] <= pos) {
			i++;
		}
		while (j + 1 < members.length && members[j + 1][0] <= pos) {
			j++;
		}
		const owner = i >= 0 && pos < statements[i][1] ? statements[i][2] : 'Skip';
		const statement = typeof owner === 'object' ? owner.Decl : owner === 'Init' ? 0 : null;
		if (owner === 'ExportList') {
			exportRanges.add(ranges.length);
		}
		ranges.push([pos, statement, j >= 0 && pos < members[j][1] ? members[j][2] : statement]);
	}
	function index(pos: number) {
		let lo = 0;
		let hi = ranges.length;
		while (lo < hi) {
			const mid = (lo + hi) >>> 1;
			if (ranges[mid][0] <= pos) {
				lo = mid + 1;
			} else {
				hi = mid;
			}
		}
		return lo - 1;
	}
	return { ranges, index, starts, receivers, exportRanges, ordered, enums, runtime };
}

function bind(input: ScopeInput) {
	const spans = ownership(input);
	const { ranges, index } = spans;
	const roots = new Map<string, number>();
	const keys: string[] = [];
	const members = input.declarations.map(() => new Map<string, number>());
	const children: number[][] = input.declarations.map(() => []);
	const refs: Reference[][] = input.declarations.map(() => []);
	const gates = input.declarations.map(() => 0n);
	const counts = new Map<string, number>();
	for (const [i, declaration] of input.declarations.entries()) {
		if (declaration.Root) {
			keys.push(uniqueKey(roots, declaration.Root.length ? declaration.Root.join(',') : '<anonymous>'));
			counts.clear();
			continue;
		}
		const [parent, name, instance] = declaration.Member;
		keys.push(uniqueKey(counts, `${keys[parent]}${instance ? '.prototype' : ''}.${name}`));
		children[parent].push(i);
		if (instance) {
			gates[i] = nameId(name);
		} else {
			const first = members[parent].get(name);
			if (first === undefined) {
				members[parent].set(name, i);
			} else {
				// Accessor pairs resolve through their first declaration.
				refs[first].push({ Local: i });
			}
		}
	}
	function localRef(src: number, local: number, member: string | null) {
		const target = member === null ? local : (members[local].get(member) ?? local);
		if (src !== target) {
			refs[src].push({ Local: target });
		}
	}
	for (const [pos, property] of input.receivers) {
		const src = ranges[index(pos)]?.[2] ?? null;
		if (src === null || !spans.receivers.has(src)) {
			continue;
		}
		const declaration = input.declarations[src];
		if (declaration.Member) {
			localRef(src, declaration.Member[0], property);
		}
	}
	const used = new Set<number>();
	const byName = new Map<string, ExportTarget[]>();
	const locals = input.symbols.map(([name, binding, positions, references]) => {
		const targets: number[] = [];
		if (binding === null) {
			for (const pos of positions) {
				const d = ranges[index(pos)]?.[name === null ? 2 : 1] ?? null;
				if (d !== null && !targets.includes(d)) {
					targets.push(d);
				}
			}
		}
		if (name !== null && (binding !== null || targets.length)) {
			byName.set(name, binding === null ? targets.map(Local => ({ Local })) : [{ Binding: binding }]);
		}
		for (const [pos, member] of references) {
			const range = index(pos);
			const src = ranges[range]?.[2] ?? null;
			if (src === null) {
				if (binding !== null && spans.exportRanges.has(range)) {
					used.add(binding);
				}
				continue;
			}
			if (binding !== null) {
				used.add(binding);
				refs[src].push({ Import: { binding, member } });
			} else {
				for (const local of targets) {
					localRef(src, local, member);
				}
			}
		}
		return targets;
	});
	for (const [exported, local] of input.local_exports) {
		for (const target of byName.get(local) ?? []) {
			input.exports.push([exported, target]);
		}
	}
	const decls = keys.map((key, i) => [key, [...members[i]].sort(([a], [b]) => compare(a, b)), children[i]]);
	return { layout: { decls, locals, ranges }, scope: { spans, keys, children, gates, refs, used, targets: input.exports.sort(([a], [b]) => compare(a, b)) } };
}

type BoundScope = ReturnType<typeof bind>['scope'];

class DeclarationBytes {
	private buffer = Buffer.allocUnsafe(128);
	length = 0;

	private reserve(size: number) {
		if (this.length + size > this.buffer.length) {
			const next = Buffer.allocUnsafe(Math.max(this.length + size, this.buffer.length * 2));
			next.set(this.buffer);
			this.buffer = next;
		}
	}

	append(data: Buffer, start: number, size: number) {
		this.reserve(size);
		this.length += data.copy(this.buffer, this.length, start, start + size);
	}

	push(byte: number) {
		this.reserve(1);
		this.buffer[this.length++] = byte;
	}

	view(start = 0) {
		return this.buffer.subarray(start, this.length);
	}
}

function syntaxBytes(s: Syntax, data: Buffer, { ranges, index, ordered, runtime }: BoundScope['spans'], keys: string[]) {
	const content = keys.map(() => new DeclarationBytes());
	const initializers: bigint[] = [];
	let offset = s.source_size;
	let pos = 0;
	let range = -1;
	let excluded = 0;
	function uint() {
		if (data[offset] < 128) {
			return data[offset++];
		}
		let value = 0;
		for (let shift = 0; shift <= 28 && offset < data.length; shift += 7) {
			const byte = data[offset++];
			value |= (byte & 127) << shift;
			if (byte < 128) {
				return value >>> 0;
			}
		}
		throw new Error('Invalid syntax offset');
	}
	function owner() {
		const delta = uint();
		const step = (delta >>> 1) ^ -(delta & 1);
		pos += step;
		if (step < 0) {
			range = index(pos);
			while (excluded && s.excluded[excluded - 1][1] > pos) {
				excluded--;
			}
		}
		while (excluded < s.excluded.length && s.excluded[excluded][1] <= pos) {
			excluded++;
		}
		if (excluded < s.excluded.length && s.excluded[excluded][0] <= pos) {
			return null;
		}
		while (range + 1 < ranges.length && ranges[range + 1][0] <= pos) {
			range++;
		}
		return ranges[range]?.[2] ?? null;
	}
	let statement = 0;
	let initStart = 0;
	let entered = -1;
	function finish() {
		if (runtime[statement][1] === 0) {
			initializers.push(hash(content[0].view(initStart)) ^ 1n);
			initStart = content[0].length;
		}
	}
	while (offset < s.node_offset) {
		const d = owner();
		const size = uint();
		if (d === null || !size) {
			continue;
		}
		while (statement + 1 < runtime.length && runtime[statement + 1][0] <= pos) {
			finish();
			statement++;
		}
		if (entered !== d && ordered.has(d)) {
			const parent = content[runtime[statement][1]];
			parent.push(0xfa);
			const key = bytes(keys[d]);
			parent.append(key, 0, key.length);
		}
		entered = d;
		const target = content[d];
		target.append(data, pos, size);
		target.push(0xff);
	}
	while (statement < runtime.length) {
		finish();
		statement++;
	}
	// Identical tokens can parse differently after automatic semicolon insertion.
	pos = 0;
	range = -1;
	excluded = 0;
	while (offset < data.length) {
		const d = owner();
		const kind = data[offset++];
		if (d !== null) {
			content[d].push(0xfb);
			content[d].push(kind);
		}
	}
	if (offset !== data.length) {
		throw new Error('Invalid syntax frame');
	}
	return { content, initializers };
}

function extract(s: Syntax, data: Buffer, { spans, refs, used, targets, keys, children, gates }: BoundScope) {
	const { decls, bindings, specs } = s;
	if (decls.length !== keys.length) {
		throw new Error('Incomplete declaration layout');
	}
	for (const [i, [, extra]] of decls.entries()) {
		for (const ref of extra) {
			refs[i].push(ref);
		}
	}
	const imports = s.pending_imports.map(([spec, ids]) => [spec, ids.some(id => used.has(id))]);
	const global = effects(s, refs, children, spans.starts);
	const uses = decls.map(() => new Set<bigint>());
	for (const [d, name] of s.uses) {
		uses[d].add(nameId(name));
	}

	const { content, initializers } = syntaxBytes(s, data, spans, keys);
	function imported(index: number) {
		const { spec, imported } = bindings[index];
		const name = imported === 'Default' ? '<default>' : imported === 'Namespace' ? '<namespace>' : imported.Named;
		return [specs[spec], name];
	}
	const hashes = content.map((value, d) => {
		const tokens = value.view();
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
	for (const [d, previous] of spans.enums) {
		hashes[d] = hash(Buffer.concat([littleEndian(hashes[d]), littleEndian(previous === null ? 0n : hashes[previous])]));
	}
	const order: [bigint, number][] = [];
	let init = 0;
	for (const [, d] of spans.runtime) {
		if (!d) {
			order.push([initializers[init++], 0]);
		} else {
			const nodes = [d, ...children[d]].filter(n => s.order_pos[n] !== 0xffffffff);
			nodes.sort((a, b) => s.order_pos[a] - s.order_pos[b] || a - b);
			for (const n of nodes) {
				order.push([hash(bytes(keys[n])), n]);
			}
		}
	}
	// Include the binding of each export, even if its target declaration did not change.
	const exports = new Map<string, bigint>();
	for (const [name, target] of targets) {
		let value: string;
		if (target.Local !== undefined) {
			value = 'local:' + keys[target.Local];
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
	const result = decls.map(([pinned], d) => [hashes[d], refs[d], gates[d], [...uses[d]].sort(byId), pinned]);
	const segments = [...new Set(s.segments.map(nameId))].sort(byId);
	return { decls: result, order, imports, global, targets, exports: [...exports], star, segments, ...heritage(s) };
}

if (import.meta.main) {
	const { rawJSON } = JSON as JSON & { rawJSON(value: string): unknown };
	// Length-prefixed JSON metadata followed by the lexer and syntax-tree bytes.
	let buffer = Buffer.alloc(65536);
	let length = 0;
	// Each analysis thread binds one module, then sends its effects and tokens.
	let scope: BoundScope | undefined;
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
		const input: Syntax | ScopeInput | string[] | null = JSON.parse(buffer.toString('utf8', 8, start));
		const payload = buffer.subarray(start, length);
		let result: unknown;
		if (input === null || Array.isArray(input)) {
			result = input === null ? hash(payload) : input.map(nameId);
		} else if (input.declarations) {
			const bound = bind(input);
			scope = bound.scope;
			result = bound.layout;
		} else {
			if (!scope) {
				throw new Error('Missing lexical scope');
			}
			result = extract(input, payload, scope);
			scope = undefined;
		}
		console.log(JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? rawJSON(v.toString()) : v)));
		length = 0;
	}
}
