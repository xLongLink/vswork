/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { GraphSpec, resolveGraph } from './packageImpact.ts';

type ImportRef = { binding: number; member: string | null };
export type Reference = { Local?: number; Import?: ImportRef; All?: number; Global?: string };
type Named = { spec: number; name: string };
export type ExportTarget = { Local?: number; Binding?: number; ReExport?: Named; Namespace?: number };
export type Origin = 'External' | { Local?: string; Import?: Named };
export type Heritage = 'External' | { Super?: Reference; Interface?: Named };
interface Declaration {
	pinned: boolean;
	children?: number[];
	members?: [string, number][];
	refs?: Reference[];
	heritage?: Heritage[];
	gate?: string;
	uses?: string[];
}
interface Facts {
	error?: boolean;
	decls: Declaration[];
	specs: GraphSpec[];
	bindings: { spec: number; imported: 'Namespace' | 'Default' | { Named: string } }[];
	exports: [string, ExportTarget][];
	export_decls: [string, number][];
	star_decl: number | null;
	stars: number[];
	type_decls: [string, Origin[]][];
	loads: number[];
	global_effects: boolean;
}
interface SnapshotInput {
	aliases: [string, string][];
	builtins: string[];
	implicit: string[];
	entries: [string, Facts | null][];
	tests: [number, 'UnitTest' | 'IntegrationTest'][];
}

type Adjacency = number[][];
function reach(edges: Adjacency, seeds: number[]) {
	const seen = new Uint8Array(edges.length);
	const stack = seeds.slice();
	while (stack.length) {
		const v = stack.pop()!;
		if (seen[v]) {
			continue;
		}
		seen[v] = 1;
		for (const u of edges[v]) {
			if (!seen[u]) {
				stack.push(u);
			}
		}
	}
	return seen;
}

function testDataFolders({ entries, tests }: SnapshotInput) {
	const parent = (path: string) => path.substring(0, path.lastIndexOf('/'));
	const siblings = new Map<string, number[]>();
	for (const [file] of tests) {
		const dir = parent(entries[file][0]);
		const files = siblings.get(dir) ?? [];
		files.push(file);
		siblings.set(dir, files);
	}
	const folders = new Map<string, boolean>();
	for (const [path, module] of entries) {
		for (let dir = parent(path); dir; dir = parent(dir)) {
			if (siblings.has(parent(dir))) {
				folders.set(dir, module !== null || folders.get(dir) === true);
			}
		}
	}
	const groups = new Map<string, [string, number[]][]>();
	for (const [dir, hasModule] of folders) {
		if (hasModule) {
			continue;
		}
		const name = dir.slice(dir.lastIndexOf('/') + 1);
		const group = groups.get(name) ?? [];
		group.push([dir, siblings.get(parent(dir))!]);
		groups.set(name, group);
	}
	return [...groups].sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}

function link(input: SnapshotInput, resolve: typeof resolveGraph, groups: ReturnType<typeof testDataFolders>, folderRoots: number[][]) {
	const { entries, implicit } = input;
	const facts = entries.map(([, module]) => module);
	const { resolutions, packages: packageNames, reads: paths, dataDirs } = resolve(input);
	const base: number[] = [];
	const nodeFile: number[] = [];
	const declarations: (Declaration | undefined)[] = [];
	for (const [f, module] of facts.entries()) {
		base.push(nodeFile.length);
		for (const decl of module?.decls ?? [undefined]) {
			nodeFile.push(f);
			declarations.push(decl);
		}
	}
	const fileEnd = nodeFile.length;
	const forward: Adjacency = nodeFile.map(() => []);
	const reverse: Adjacency = nodeFile.map(() => []);
	const all: Adjacency = entries.map(() => []);
	const runtime: Adjacency = entries.map(() => []);
	const loaders: Adjacency = entries.map(() => []);
	const order: (string | number)[][] = entries.map(() => []);
	const packages = new Map<string, number>();
	const globals = new Map<string, number>();
	const surfaces = new Map<number, number>();
	const pending: number[] = [];
	const memo = entries.map(() => new Map<string, number[]>());
	const linked = new Uint8Array(entries.length);
	const reads = new Map<string, [number[], number[]]>();
	const computed = new Map<string, [string, string, number, number][]>();
	let edges = 0;
	let unresolved = 0;
	function edge(u: number, v: number) {
		forward[u].push(v);
		reverse[v].push(u);
		edges++;
	}
	function node<K>(nodes: Map<K, number>, key: K) {
		let id = nodes.get(key);
		if (id === undefined) {
			id = nodeFile.length;
			nodeFile.push(0xffffffff);
			forward.push([]);
			reverse.push([]);
			nodes.set(key, id);
		}
		return id;
	}
	function surface(f: number) {
		if (!surfaces.has(f)) {
			pending.push(f);
		}
		return node(surfaces, f);
	}
	function spec(f: number, index: number) {
		// Allocate packages in first-use order alongside globals and whole modules.
		if (!linked[f]) {
			linked[f] = 1;
			for (const target of resolutions[f]) {
				if (target.Pkg !== undefined) {
					target.Pkg = node(packages, packageNames[target.Pkg]);
				}
			}
		}
		return resolutions[f][index];
	}
	function exported(f: number, name: string, depth: number): number[] {
		const module = facts[f];
		if (!module) {
			return [base[f]];
		}
		if (depth > 24) {
			return [];
		}
		const known = memo[f].get(name);
		if (known) {
			return known;
		}
		const out: number[] = [];
		for (const [key, target] of module.exports) {
			if (key !== name) {
				continue;
			}
			if (target.Local !== undefined) {
				out.push(base[f] + target.Local);
			} else if (target.Binding !== undefined) {
				out.push(...binding(f, { binding: target.Binding, member: null }, depth + 1));
			} else {
				const { File, Pkg } = spec(f, target.ReExport?.spec ?? target.Namespace!);
				if (File !== undefined) {
					out.push(...(target.ReExport ? exported(File, target.ReExport.name, depth + 1) : [surface(File)]));
				} else if (Pkg !== undefined) {
					out.push(Pkg);
				}
			}
		}
		if (out.length) {
			const decl = module.export_decls.find(([key]) => key === name);
			if (decl) {
				out.push(base[f] + decl[1]);
			}
		} else {
			for (const star of module.stars) {
				const { File } = spec(f, star);
				if (File !== undefined) {
					out.push(...exported(File, name, depth + 1));
					if (out.length) {
						if (module.star_decl !== null) {
							out.push(base[f] + module.star_decl);
						}
						break;
					}
				}
			}
		}
		memo[f].set(name, out);
		return out;
	}
	function binding(f: number, ref: ImportRef, depth = 0): number[] {
		const { spec: index, imported } = facts[f]!.bindings[ref.binding];
		const { File, Pkg } = spec(f, index);
		if (File === undefined) {
			return Pkg === undefined ? [] : [Pkg];
		}
		if (imported === 'Namespace') {
			const targets = ref.member === null ? [] : exported(File, ref.member, depth);
			return targets.length ? targets : [surface(File)];
		}
		const targets = exported(File, imported === 'Default' ? 'default' : imported.Named, depth);
		return ref.member === null
			? targets
			: targets.map(v => {
					const member = declarations[v]?.members?.find(([name]) => name === ref.member);
					return member ? base[nodeFile[v]] + member[1] : v;
				});
	}
	function read(path: string, u: number, f: number) {
		const pair = reads.get(path) ?? [[], []];
		pair[0].push(u);
		pair[1].push(f);
		reads.set(path, pair);
	}
	for (const [f, module] of facts.entries()) {
		if (!module) {
			continue;
		}
		const b = base[f];
		for (const [i, s] of module.specs.entries()) {
			const { File } = spec(f, i);
			if (File !== undefined && File !== f) {
				all[File].push(f);
				if (!s.type_only) {
					runtime[File].push(f);
				}
			}
		}
		for (const [d, decl] of module.decls.entries()) {
			const u = b + d;
			if (decl.pinned && d) {
				edge(b, u);
			}
			for (const child of decl.children ?? []) {
				edge(u, b + child);
			}
			for (const ref of decl.refs ?? []) {
				if (ref.Local !== undefined) {
					edge(u, b + ref.Local);
				} else if (ref.Import) {
					const targets = binding(f, ref.Import);
					for (const v of targets) {
						edge(u, v);
					}
					if (!targets.length) {
						const { spec: index, imported } = module.bindings[ref.Import.binding];
						const { File } = spec(f, index);
						if (File !== undefined) {
							unresolved++;
							if (process.env.RIPPLE_DEBUG !== undefined) {
								const label = typeof imported === 'string' ? imported : `Named(${JSON.stringify(imported.Named)})`;
								console.error(`unresolved: ${entries[f][0]} imports ${label} from ${module.specs[index].specifier}`);
							}
							edge(u, surface(File));
						}
					}
				} else if (ref.Global !== undefined) {
					edge(u, node(globals, ref.Global));
				} else {
					const { File, Pkg, Read, DataDir } = spec(f, ref.All!);
					if (File !== undefined) {
						edge(u, surface(File));
					} else if (Pkg !== undefined) {
						edge(u, Pkg);
					} else if (Read !== undefined) {
						read(paths[Read], u, f);
					} else if (DataDir !== undefined) {
						const [dir, start, end] = dataDirs[DataDir];
						const refs = computed.get(dir) ?? [];
						refs.push([start, end, u, f]);
						computed.set(dir, refs);
					}
				}
			}
		}
		for (const index of module.loads) {
			const { File, Pkg } = spec(f, index);
			if (File !== undefined) {
				edge(b, base[File]);
				loaders[File].push(f);
				order[f].push(File);
			} else if (Pkg !== undefined) {
				edge(b, Pkg);
				order[f].push(module.specs[index].specifier);
			}
		}
	}
	for (const [i, [, folders]] of groups.entries()) {
		const roots = folderRoots[i];
		if (!roots.length) {
			continue;
		}
		const seen = reach(loaders, roots);
		for (const [folder, files] of folders) {
			for (const f of files) {
				if (seen[f]) {
					read(folder, base[f], f);
				}
			}
		}
	}
	function external(f: number, type: Named, seen: Set<string>): boolean {
		const { File } = spec(f, type.spec);
		return File === undefined || externalType(File, type.name, seen);
	}
	function externalType(f: number, name: string, seen: Set<string>): boolean {
		const key = `${f}:${name}`;
		if (seen.has(key)) {
			return false;
		}
		seen.add(key);
		const module = facts[f];
		if (!module) {
			return true;
		}
		const origins = module.type_decls.find(([n]) => n === name);
		if (origins) {
			return origins[1].some(
				origin => origin === 'External' || (origin.Import ? external(f, origin.Import, seen) : externalType(f, origin.Local!, seen))
			);
		}
		return module.stars.some(index => {
			const { File, Pkg } = spec(f, index);
			return Pkg !== undefined || (File !== undefined && externalType(File, name, seen));
		});
	}
	// External callers can invoke inherited methods even if their names never occur locally.
	const open = new Set<number>();
	const subclasses = new Map<number, number[]>();
	for (const [u, decl] of declarations.entries()) {
		if (!decl?.heritage) {
			continue;
		}
		const f = nodeFile[u];
		for (const h of decl.heritage) {
			if (h === 'External' || (h.Interface && external(f, h.Interface, new Set()))) {
				open.add(u);
			} else if (h.Super) {
				const ref = h.Super;
				const targets = ref.Local !== undefined ? [base[f] + ref.Local] : ref.Import ? binding(f, ref.Import) : [];
				if (!targets.length || targets.some(t => !facts[nodeFile[t]])) {
					open.add(u);
				}
				for (const t of targets) {
					const children = subclasses.get(t) ?? [];
					children.push(u);
					subclasses.set(t, children);
				}
			}
		}
	}
	let ungated = 0;
	for (const u of open) {
		for (const child of subclasses.get(u) ?? []) {
			open.add(child);
		}
		for (const child of declarations[u]?.children ?? []) {
			const decl = declarations[base[nodeFile[u]] + child]!;
			if (decl.gate) {
				ungated++;
				delete decl.gate;
			}
		}
	}
	if (process.env.RIPPLE_DEBUG !== undefined) {
		console.error(`${ungated} methods of ${open.size} classes that code outside the analysis may call`);
	}
	// Whole-module references can form cycles through namespace and star re-exports.
	while (pending.length) {
		const f = pending.pop()!;
		const u = surfaces.get(f)!;
		for (let v = base[f]; v < (base[f + 1] ?? fileEnd); v++) {
			edge(u, v);
		}
		const module = facts[f];
		if (!module) {
			continue;
		}
		for (const [name, target] of module.exports) {
			if (target.Local === undefined) {
				for (const v of exported(f, name, 0)) {
					edge(u, v);
				}
			}
		}
		for (const star of module.stars) {
			const { File, Pkg } = spec(f, star);
			if (File !== undefined) {
				edge(u, surface(File));
			} else if (Pkg !== undefined) {
				edge(u, Pkg);
			}
		}
	}
	const summary = {
		base,
		nodeFile,
		fileEnd,
		packages: Object.fromEntries(packages),
		globals: Object.fromEntries(globals)
	};
	if (process.env.RIPPLE_DEBUG !== undefined) {
		const directories = [...reads].sort(([a], [b]) => a.split('/').length - b.split('/').length || Buffer.byteLength(a) - Buffer.byteLength(b));
		for (const [path, [, files]] of directories.slice(0, 40)) {
			const examples = files.slice(0, 3).map(f => entries[f][0]);
			console.error(`read by path: ${path} <- ${files.length} refs, e.g. ${examples.join(', ')}`);
		}
	}
	const tests = input.tests.map(([index]) => index);
	const pathsByIndex = entries.map(([path]) => path);
	const modules = facts.map(module => module?.global_effects);
	const errors = facts.filter(module => module?.error).length;
	const units = input.tests.filter(([, role]) => role === 'UnitTest').length;
	return {
		summary,
		reads,
		computed,
		forward,
		reverse,
		all,
		runtime,
		order,
		declarations,
		implicit,
		tests,
		paths: pathsByIndex,
		surfaces,
		loaders,
		modules,
		errors,
		units,
		edges,
		unresolved
	};
}

type Graph = ReturnType<typeof link>;
type Step = [number, number | null];
interface Revision {
	decls: [string, string][];
	order: [string, number][];
}

function compareRevisions(base: Revision, head: Revision, explain: boolean) {
	const before = new Map(base.decls);
	const after = new Map(head.decls);
	const baseSeeds: number[] = [];
	const headSeeds: number[] = [];
	const names: string[] = [];
	head.decls.forEach(([key, hash], i) => {
		if (before.get(key) !== hash) {
			headSeeds.push(i);
			if (explain) {
				names.push(key);
			}
		}
	});
	base.decls.forEach(([key, hash], i) => {
		if (after.get(key) !== hash) {
			baseSeeds.push(i);
			if (explain && !after.has(key)) {
				names.push(`${key} (removed)`);
			}
		}
	});
	// Ignore insertions and deletions when comparing relative evaluation order.
	function common(a: Revision, b: Revision) {
		const ids = new Set(b.order.map(([id]) => id));
		return a.order.filter(([id]) => ids.has(id));
	}
	const left = common(base, head);
	const right = common(head, base);
	for (let i = 0; i < Math.min(left.length, right.length); i++) {
		if (left[i][0] !== right[i][0]) {
			baseSeeds.push(left[i][1]);
			headSeeds.push(right[i][1]);
		}
	}
	return { baseSeeds, headSeeds, names };
}

type ReadPath = [path: string, data: boolean];
type Readers = [nodes: number[], files: number[]];

function readers(graph: Graph, [path, data]: ReadPath): Readers {
	const nodes: number[] = [];
	const files: number[] = [];
	function include(key: string) {
		const pair = graph.reads.get(key);
		if (pair) {
			for (const node of pair[0]) {
				nodes.push(node);
			}
			for (const file of pair[1]) {
				files.push(file);
			}
		}
	}
	include(path);
	for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) {
		const dir = path.slice(0, i);
		include(dir);
		if (data) {
			const suffix = path.slice(i + 1);
			for (const [start, end, node, file] of graph.computed.get(dir) ?? []) {
				if (suffix.length >= start.length + end.length && suffix.startsWith(start) && suffix.endsWith(end)) {
					nodes.push(node);
					files.push(file);
				}
			}
		}
	}
	return [nodes, files];
}

interface ChangedFile {
	path: string;
	all: string | null;
	integration: string | null;
	base: FileSide;
	head: FileSide;
	changes: { headSeeds: number[]; baseSeeds: number[]; names: string[]; loadsChanged: boolean } | null;
}

interface FileSide {
	file: number | null;
	start: number;
	end: number;
	module: boolean;
}

interface SelectionInput {
	kind: 'select';
	files: ChangedFile[];
	explain: boolean;
	parseError: string | null;
	injectedGlobals: [string, string][];
	base: Pick<Graph['summary'], 'packages' | 'globals'>;
}

interface Dependencies {
	runAll: string | null;
	runAllIntegration: string | null;
	packages: string[];
	packageJson: boolean;
}

interface SelectedFiles {
	decl: string[];
	fileAll: string[];
	fileRuntime: string[];
}

interface Harness {
	file: number;
	runner: string;
	names: string[];
	exports: [id: string, local: number | null][];
}

function addFile(side: FileSide, readers: Readers, local: number[] | undefined, seeds: number[], files: number[]) {
	for (const node of readers[0]) {
		seeds.push(node);
	}
	if (side.file !== null) {
		files.push(side.file);
	}
	for (const file of readers[1]) {
		files.push(file);
	}
	if (local) {
		for (const node of local) {
			seeds.push(side.start + node);
		}
	} else {
		for (let node = side.start; node < side.end; node++) {
			seeds.push(node);
		}
	}
}

// Yield only for data outside this graph. Harness queries can use this graph while selection is suspended.
function* selectTests(
	graph: Graph,
	input: SelectionInput,
	selected: (seeds: number[], files: number[]) => SelectedFiles
): Generator<unknown, unknown, unknown> {
	const headSeeds: number[] = [];
	const baseSeeds: number[] = [];
	const headFiles: number[] = [];
	const baseFiles: number[] = [];
	let runAll: string | null = null;
	let runAllIntegration: string | null = null;
	const paths = new Set<string>();
	const scripts: string[] = [];
	const lookups: ReadPath[] = input.files.map(({ path, base, head }) => [path, !base.module && !head.module]);
	const previous = (yield { Readers: lookups }) as Readers[];
	for (const [i, { path, base, head, changes, all, integration }] of input.files.entries()) {
		paths.add(path);
		addFile(head, readers(graph, lookups[i]), changes?.headSeeds, headSeeds, headFiles);
		addFile(base, previous[i], changes?.baseSeeds, baseSeeds, baseFiles);
		if (all !== null) {
			runAll ??= `${all} (${path})`;
		}
		if (integration !== null) {
			runAllIntegration ??= `${integration} (${path})`;
		}
		if (!head.module && /\.[cm]?[jt]s$/.test(path) && !path.endsWith('.d.ts')) {
			scripts.push(path);
		}
		if (input.explain && changes) {
			const total = Math.max(base.end - base.start, head.end - head.start);
			const { names } = changes;
			console.error(`${path}: ${names.length} of ${total} declarations changed${names.length ? ': ' + names.join(', ') : ''}`);
		} else if (input.explain && (head.module || base.module)) {
			console.error(`${path}: ${head.module ? 'added' : 'removed'}`);
		}
		if (changes?.loadsChanged && process.env.RIPPLE_DEBUG !== undefined) {
			console.error(`${path}: loads modules or packages with effects differently`);
		}
	}
	const headFileSeeds = headSeeds.length;
	if (input.parseError !== null) {
		runAll ??= `parse error (${input.parseError})`;
	}
	let deps: Dependencies | null = null;
	if (paths.has('package.json') || paths.has('package-lock.json') || (runAll === null && scripts.length)) {
		deps = (yield { Dependencies: runAll === null ? scripts : [] }) as Dependencies;
	}
	runAll ??= deps?.runAll ?? null;
	runAllIntegration ??= deps?.runAllIntegration ?? null;
	function addNamed(kind: 'packages' | 'globals', name: string) {
		const head = graph.summary[kind][name];
		const base = input.base[kind][name];
		if (typeof head === 'number') {
			headSeeds.push(head);
		}
		if (typeof base === 'number') {
			baseSeeds.push(base);
		}
	}
	for (const name of deps?.packages ?? []) {
		addNamed('packages', name);
	}
	for (const [name, file] of input.injectedGlobals) {
		if (file === 'package.json' ? deps?.packageJson : paths.has(file)) {
			addNamed('globals', name);
		}
	}
	if (runAll === null && headSeeds.length) {
		runAll = (yield { Harness: [true, headSeeds] }) as string | null;
	}
	if (runAll === null && baseSeeds.length) {
		runAll = (yield { Harness: [false, baseSeeds] }) as string | null;
	}
	const head = selected(headSeeds, headFiles);
	const base = (yield { Base: [baseSeeds, baseFiles] }) as SelectedFiles;
	// Removed code can select surviving tests through the base graph.
	const present = new Set(graph.paths);
	function union(key: keyof SelectedFiles) {
		return [...new Set([...head[key], ...base[key].filter(path => present.has(path))])];
	}
	return {
		Done: {
			decl: union('decl'),
			fileAll: union('fileAll'),
			fileRuntime: union('fileRuntime'),
			headSeeds,
			baseSeeds,
			headFileSeeds,
			changedDecls: headSeeds.length + baseSeeds.length,
			runAll,
			runAllIntegration,
			packages: deps?.packages.length ?? 0
		}
	};
}

type Query =
	| SelectionInput
	| { kind: 'resume'; result: unknown }
	| { kind: 'selected'; seeds: number[]; files: number[] }
	| { kind: 'replay'; tests: [file: number, count: number | null, all: boolean, runtime: boolean, selected: boolean][]; seeds: [number, string][] }
	| { kind: 'readers'; paths: ReadPath[] }
	| { kind: 'why'; test: string; runAll: string | null; selected: boolean; path: Step[]; keys: Record<number, string>; reads: ReadPath[] }
	| { kind: 'stats'; analyzeMs: number; linkMs: number; threads: number }
	| { kind: 'changes'; explain: boolean; file: number; base: Revision; head: Revision; effects: [boolean, string][] }
	| { kind: 'effects'; file: number }
	| { kind: 'harness'; seeds: number[]; modules: Harness[] }
	| { kind: 'path'; seeds: number[]; roots: number[] };

function hasEffects({ modules, paths }: Graph, file: number) {
	return modules[file] ?? paths[file].endsWith('.css');
}

function replayWork(graph: Graph, { tests, seeds }: Extract<Query, { kind: 'replay' }>) {
	let total = 0;
	let fileAll = 0;
	let fileRuntime = 0;
	let decl = 0;
	let declTestFiles = 0;
	let declIntegrationTestFiles = 0;
	for (const [, count, all, runtime, selected] of tests) {
		if (count === null) {
			declIntegrationTestFiles += Number(selected);
			continue;
		}
		const weight = Math.max(1, count);
		total += weight;
		if (all) {
			fileAll += weight;
		}
		if (runtime) {
			fileRuntime += weight;
		}
		if (selected) {
			decl += weight;
			declTestFiles++;
		}
	}
	let hub: [string, number] | null = null;
	if (decl / total > 0.05 && seeds.length) {
		const { base, fileEnd, nodeFile } = graph.summary;
		for (const [seed, key] of seeds) {
			const seen = reach(graph.reverse, [seed]);
			let reached = 0;
			for (const [file, count] of tests) {
				if (count !== null && seen.subarray(base[file], base[file + 1] ?? fileEnd).includes(1)) {
					reached++;
				}
			}
			if (!hub || reached > hub[1]) {
				hub = [`${graph.paths[nodeFile[seed]]}#${key}`, reached];
			}
		}
	}
	return { total, fileAll, fileRuntime, decl, declTestFiles, declIntegrationTestFiles, hub, units: graph.units };
}

function explain(graph: Graph, { test, runAll, selected, path, keys, reads }: Extract<Query, { kind: 'why' }>) {
	if (runAll !== null) {
		return { Ok: `every unit test runs: ${runAll}` };
	}
	if (!selected) {
		return { Ok: `the change does not select ${test}` };
	}
	if (!path.length) {
		return { Err: `found no path from ${test} to the change` };
	}
	const { summary, paths, surfaces } = graph;
	function label(node: number) {
		const file = summary.nodeFile[node];
		if (file < paths.length) {
			return keys[node] === undefined ? paths[file] : `${paths[file]} :: ${keys[node]}`;
		}
		for (const [module, surface] of surfaces) {
			if (surface === node) {
				return `${paths[module]} (whole module)`;
			}
		}
		const pkg = Object.keys(summary.packages).find(name => summary.packages[name] === node);
		if (pkg !== undefined) {
			return `package ${pkg}`;
		}
		const global = Object.keys(summary.globals).find(name => summary.globals[name] === node);
		return global === undefined ? `node ${node}` : `global ${global}`;
	}
	const lines = path.map(([node, opener]) => label(node) + (opener === null ? '' : `  (method opened by its name in ${label(opener)})`));
	const seed = path[path.length - 1][0];
	const matches = reads.filter(item => readers(graph, item)[0].includes(seed)).map(([path]) => path);
	const change = matches.length ? `reads ${matches.join(', ')} by path` : 'changed';
	return { Ok: `${lines.join('\n  -> ')}  (${change})` };
}

function stats(graph: Graph, { analyzeMs, linkMs, threads }: Extract<Query, { kind: 'stats' }>) {
	const { paths, modules, declarations, summary, units, tests, order } = graph;
	const code = modules.filter(value => value !== undefined).length;
	const roots = modules.filter(Boolean).length;
	const effectful = reach(
		graph.loaders,
		order.flatMap((items, f) => (hasEffects(graph, f) || items.some(t => typeof t === 'string') ? [f] : []))
	);
	let decls = 0;
	let pinned = 0;
	for (const declaration of declarations) {
		if (declaration) {
			decls++;
			if (declaration.pinned) {
				pinned++;
			}
		}
	}
	const lines = [
		`files: ${paths.length} (${code} modules, ${graph.errors} parse errors), unit test files: ${units}, integration test files: ${tests.length - units}`,
		`nodes: ${summary.nodeFile.length} (${decls} declarations, ${pinned} pinned to module load, ${Object.keys(summary.packages).length} packages), edges: ${graph.edges}, unresolved imports: ${graph.unresolved}`,
		`read + analyze: ${analyzeMs} ms, link: ${linkMs} ms (${threads} threads)`,
		`modules with global load-time effects: ${roots}, modules that load one (transitively): ${effectful.filter(Boolean).length} of ${code}`
	];
	if (process.env.RIPPLE_EFFECTS) {
		const ids = new Map(paths.map((path, index) => [path, index]));
		for (const path of process.env.RIPPLE_EFFECTS.split(',')) {
			let file = ids.get(path);
			if (file === undefined) {
				continue;
			}
			lines.push(`  ${path}: global_effects=${!!modules[file]} effectful=${!!effectful[file]}`);
			const chain = [];
			while (modules[file] === false && chain.length < 20) {
				const next: number | string | undefined = order[file].find(target => typeof target === 'number' && effectful[target]);
				if (typeof next !== 'number') {
					break;
				}
				chain.push(paths[next]);
				file = next;
			}
			if (chain.length) {
				lines.push(`    via ${chain.join(' -> ')}`);
			}
		}
	}
	return lines.join('\n');
}

function effectSequence(graph: Graph, file: number) {
	const { order, paths } = graph;
	const result: [boolean, string][] = [];
	const seen = new Set<number | string>([file]);
	const stack: [number, number][] = [[file, 0]];
	while (stack.length) {
		const top = stack[stack.length - 1];
		const f = top[0];
		const target = order[f][top[1]++];
		if (target === undefined) {
			stack.pop();
			if (hasEffects(graph, f)) {
				result.push([false, paths[f]]);
			}
		} else if (!seen.has(target)) {
			seen.add(target);
			if (typeof target === 'string') {
				result.push([true, target]);
			} else {
				stack.push([target, 0]);
			}
		}
	}
	return result;
}

function queryGraph(graph: Graph) {
	const {
		summary: { nodeFile, base, fileEnd },
		forward,
		reverse,
		declarations,
		implicit,
		tests
	} = graph;
	// Only names that guard a method affect reachability. Intern those once and
	// reuse the visitation stamps across the thousands of tests in a snapshot.
	const ids = new Map<string, number>();
	const gates = new Uint32Array(nodeFile.length);
	for (const [v, decl] of declarations.entries()) {
		if (decl?.gate) {
			const id = ids.get(decl.gate) ?? ids.size + 1;
			ids.set(decl.gate, id);
			gates[v] = id;
		}
	}
	const uses = declarations.map(decl => decl?.uses?.map(name => ids.get(name)).filter((id): id is number => id !== undefined));
	const used = new Uint32Array(ids.size + 1);
	const pending: number[][] = [];
	const waiting = new Uint32Array(ids.size + 1);
	const defaults = implicit.map(name => ids.get(name) ?? 0);
	const visited = new Uint32Array(nodeFile.length);
	let stamp = 0;

	// A method can be reached before the first use of its name. Release waiting
	// edges as names become available. Breadth-first traces retain the opener.
	function search(roots: number[], names: string[], targets: Set<number>, trace: boolean): Step[] | null {
		stamp++;
		for (const id of defaults) {
			used[id] = stamp;
		}
		for (const name of names) {
			used[ids.get(name) ?? 0] = stamp;
		}
		const from = new Map<number, number>();
		const namedBy = new Map<number, number>();
		const queue = roots.slice();
		for (const root of roots) {
			visited[root] = stamp;
		}
		let next = 0;
		while (next < queue.length) {
			const u = trace ? queue[next++] : queue.pop()!;
			if (targets.has(u)) {
				const path: Step[] = [];
				if (trace) {
					for (let v: number | undefined = u; v !== undefined; v = from.get(v)) {
						path.push([v, namedBy.get(gates[v]) ?? null]);
					}
				}
				return path.reverse();
			}
			for (const name of uses[u] ?? []) {
				if (used[name] === stamp) {
					continue;
				}
				used[name] = stamp;
				if (trace) {
					namedBy.set(name, u);
				}
				if (waiting[name] === stamp) {
					for (const v of pending[name]) {
						queue.push(v);
					}
				}
			}
			for (const v of forward[u]) {
				if (visited[v] === stamp) {
					continue;
				}
				visited[v] = stamp;
				if (trace) {
					from.set(v, u);
				}
				const gate = gates[v];
				if (gate && used[gate] !== stamp) {
					const list = (pending[gate] ??= []);
					if (waiting[gate] !== stamp) {
						list.length = 0;
						waiting[gate] = stamp;
					}
					list.push(v);
				} else {
					queue.push(v);
				}
			}
		}
		return null;
	}
	function dependents(seeds: number[]) {
		const seen = reach(reverse, seeds);
		const files = base.map(() => false);
		let gated = false;
		for (let v = 0; v < fileEnd; v++) {
			if (seen[v]) {
				files[nodeFile[v]] = true;
				gated ||= gates[v] !== 0;
			}
		}
		return { files, gated };
	}
	function fileNodes(file: number) {
		const roots = [];
		for (let v = base[file]; v < (base[file + 1] ?? fileEnd); v++) {
			roots.push(v);
		}
		return roots;
	}
	function dependentTests(seeds: number[]) {
		if (!seeds.length) {
			return [];
		}
		const { files, gated } = dependents(seeds);
		const targets = new Set(seeds);
		return tests.filter(f => {
			if (!files[f] || !gated) {
				return files[f];
			}
			return search(fileNodes(f), [], targets, false) !== null;
		});
	}
	function harnessReason(seeds: number[], modules: Harness[]) {
		const { files } = dependents(seeds);
		const targets = new Set(seeds);
		for (const { file, runner, names, exports } of modules) {
			if (!files[file] || graph.modules[file] === undefined || tests.includes(file)) {
				continue;
			}
			let roots: number[] = [];
			const used = new Set(names);
			for (const [id, local] of exports) {
				if (!used.has(id)) {
					continue;
				}
				if (local === null) {
					// A re-export can reach any declaration through the module surface.
					roots = fileNodes(file);
					break;
				}
				roots.push(base[file] + local);
			}
			if (search(roots.length ? roots : [base[file]], names, targets, false)) {
				return `test harness (${runner} loads ${graph.paths[file]})`;
			}
		}
		return null;
	}
	function selected(seeds: number[], files: number[]): SelectedFiles {
		const path = (f: number) => graph.paths[f];
		function imports(edges: Adjacency) {
			const marks = reach(edges, files);
			return tests.filter(f => marks[f]).map(path);
		}
		return { decl: dependentTests(seeds).map(path), fileAll: imports(graph.all), fileRuntime: imports(graph.runtime) };
	}
	let selection: ReturnType<typeof selectTests>;
	return (query: Query) => {
		switch (query.kind) {
			case 'replay':
				return replayWork(graph, query);
			case 'why':
				return explain(graph, query);
			case 'readers':
				return query.paths.map(item => readers(graph, item));
			case 'stats':
				return stats(graph, query);
			case 'select':
				selection = selectTests(graph, query, selected);
				return selection.next().value;
			case 'resume':
				return selection.next(query.result).value;
			case 'selected':
				return selected(query.seeds, query.files);
			case 'changes': {
				const changes = compareRevisions(query.base, query.head, query.explain);
				const effects = effectSequence(graph, query.file);
				const loadsChanged =
					effects.length !== query.effects.length || effects.some(([pkg, name], i) => pkg !== query.effects[i][0] || name !== query.effects[i][1]);
				if (loadsChanged) {
					changes.baseSeeds.push(0);
					changes.headSeeds.push(0);
				}
				return { ...changes, loadsChanged };
			}
			case 'effects':
				return effectSequence(graph, query.file);
			case 'path':
				return search(query.roots, [], new Set(query.seeds), true);
			case 'harness':
				return harnessReason(query.seeds, query.modules);
		}
	};
}

// The first request contains the entire snapshot. Decode it once, even across many pipe reads.
async function* requests() {
	let chunks: Uint8Array[] = [];
	for await (const chunk of Bun.stdin.stream()) {
		let start = 0;
		for (let end = chunk.indexOf(10); end !== -1; end = chunk.indexOf(10, start)) {
			chunks.push(chunk.subarray(start, end));
			const payload = Buffer.concat(chunks);
			chunks = [];
			yield JSON.parse(payload.toString());
			start = end + 1;
		}
		if (start < chunk.length) {
			chunks.push(chunk.subarray(start));
		}
	}
}

async function readGraph(input: ReturnType<typeof requests>, resolve: typeof resolveGraph) {
	const snapshot: SnapshotInput = (await input.next()).value;
	const groups = testDataFolders(snapshot);
	// Ask for matching module indices instead of transferring every cached path segment.
	console.log(JSON.stringify(groups.map(([name]) => name)));
	const roots: number[][] = (await input.next()).value;
	return link(snapshot, resolve, groups, roots);
}

if (import.meta.main) {
	// The executable supplies the resolver so historical checkouts supply only data.
	const { resolveGraph }: typeof import('./packageImpact.ts') = await import(
		'data:application/typescript;base64,' + Buffer.from(process.env.RIPPLE_RESOLVER!).toString('base64')
	);
	const input = requests();
	const graph = await readGraph(input, resolveGraph);
	const query = queryGraph(graph);
	console.log(JSON.stringify(graph.summary));
	for await (const request of input) {
		console.log(JSON.stringify(query(request)));
	}
}
