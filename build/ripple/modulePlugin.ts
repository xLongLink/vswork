/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { writeFileSync } from 'node:fs';
import type { Context, ESTree, Visitor } from '../lint/utils.ts';
import { extract, type Syntax } from './facts.ts';
import type { ExportTarget, Origin } from './graph.ts';
import { moduleReferences } from './runnerPlugin.ts';

// These tags are part of Ripple's declaration hash format (OXC 0.155 AstType).
const kind = {
	name: 1,
	reference: 2,
	binding: 3,
	array: 6,
	object: 8,
	property: 9,
	member: 14,
	variable: 42,
	declarator: 43,
	exported: 90,
	default: 93,
	boolean: 97,
	null: 98,
	number: 99,
	string: 100,
	enum: 119,
	enumBody: 120,
	enumMember: 121
};

function analyze(source: Context['sourceCode'], program: ESTree.Program, aliases: string[]) {
	const refs = moduleReferences(source);
	if (!refs || source.hasBOM) {
		return;
	}
	const bytes = Buffer.from(source.text);
	const offsets = new Uint32Array(source.text.length + 1);
	let index = 0;
	for (let i = 0; i < bytes.length;) {
		offsets[index++] = i;
		const c = bytes[i];
		if (c >= 240) {
			index++;
		}
		i += c < 128 ? 1 : c < 224 ? 2 : c < 240 ? 3 : 4;
	}
	offsets[index] = bytes.length;

	const stream: number[] = [];
	let last = 0;
	function uint(n: number) {
		while (n >= 128) {
			stream.push((n & 127) | 128);
			n >>>= 7;
		}
		stream.push(n);
	}
	function emit(node: { start: number }, tag: number) {
		const pos = offsets[node.start];
		const delta = pos - last;
		uint((delta << 1) ^ (delta >> 31));
		last = pos;
		uint(tag);
	}
	for (const token of program.tokens) {
		emit(token, offsets[token.end] - offsets[token.start]);
	}
	last = 0;
	const s: Syntax = {
		scope: { statements: [], symbols: [], receivers: [], local_exports: [] },
		globals: [],
		paths: [],
		aliases,
		types: [],
		classes: [],
		segments: [],
		uses: [],
		pure: { functions: [], objects: [], mutators: [] },
		specs: [],
		bindings: [],
		pending_imports: [],
		stars: [],
		contexts: [],
		variables: [],
		false_consts: [],
		operations: [],
		debug: false,
		excluded: [],
		source_size: bytes.length,
		node_offset: bytes.length + stream.length
	};
	const loads: number[] = [];
	const specs: [string, boolean][] = [];
	const origins = new Map<string, Origin>();
	const localTypes: [name: string, bases: string[], exported: boolean][] = [];
	const locals = new Set<string>();
	const reexports: Syntax['types'] = [];
	function segment(text: string) {
		for (const part of text.split(/[/\\]/)) {
			if (/^[a-zA-Z0-9_@.-]{1,100}$/.test(part)) {
				s.segments.push(part);
			}
		}
	}
	function symbol(id: ESTree.BindingIdentifier, binding: number | null) {
		const uses = refs!.get(id.start);
		if (!uses) {
			return false;
		}
		locals.add(id.name);
		s.scope.symbols.push([
			id.start,
			id.name,
			binding,
			[offsets[id.start]],
			uses.map(({ identifier }) => {
				const parent = identifier.parent;
				const member = parent.type === 'MemberExpression' && parent.object === identifier && !parent.computed && parent.property.type === 'Identifier';
				return [offsets[identifier.start], member ? parent.property.name : null];
			})
		]);
		return true;
	}
	function typeSyntax(node: ESTree.Node) {
		for (const token of source.getTokens(node)) {
			if (token.type === 'Template' || (token.type === 'String' && token.value.includes('\\'))) {
				return false;
			}
			if (token.type === 'String') {
				segment(token.value.slice(1, -1));
			}
		}
		return true;
	}
	type Members = [number, number, string, 'Object' | 'Enum' | 'ImplicitEnum'][];
	function expression(node: ESTree.Node, members?: Members): boolean {
		switch (node.type) {
			case 'TSAsExpression':
			case 'TSSatisfiesExpression':
				if (!typeSyntax(node.typeAnnotation) || !expression(node.expression, members)) {
					return false;
				}
				s.excluded.push([offsets[node.expression.end], offsets[node.end]]);
				return true;
			case 'Identifier':
				emit(node, kind.reference);
				return true;
			case 'Literal': {
				const v = node.value;
				if (typeof v === 'string') {
					if (v.includes('/') || aliases.some(prefix => v.startsWith(prefix)) || !v.isWellFormed()) {
						return false;
					}
					segment(v);
					if (/^[a-zA-Z_$][a-zA-Z0-9_$]{0,78}$/.test(v)) {
						s.uses.push([offsets[node.start], v]);
					}
					emit(node, kind.string);
				} else if (v === null || typeof v === 'number' || typeof v === 'boolean') {
					emit(node, v === null ? kind.null : typeof v === 'number' ? kind.number : kind.boolean);
				} else {
					return false;
				}
				return true;
			}
			case 'MemberExpression':
				if (
					node.computed ||
					node.property.type !== 'Identifier' ||
					node.object.type !== 'Identifier' ||
					['globalThis', 'self', 'window'].includes(node.object.name)
				) {
					return false;
				}
				emit(node, kind.member);
				emit(node.object, kind.reference);
				emit(node.property, kind.name);
				s.uses.push([offsets[node.start], node.property.name]);
				return true;
			case 'ArrayExpression':
				emit(node, kind.array);
				return node.elements.every(item => item !== null && expression(item));
			case 'ObjectExpression':
				emit(node, kind.object);
				for (const p of node.properties) {
					if (p.type !== 'Property' || p.computed || p.key.type !== 'Identifier' || p.method) {
						return false;
					}
					emit(p, kind.property);
					emit(p.key, kind.name);
					if (!expression(p.value)) {
						return false;
					}
					members?.push([offsets[p.start], offsets[p.end], p.key.name, 'Object']);
				}
				return true;
			default:
				return false;
		}
	}
	for (const statement of program.body) {
		const start = offsets[statement.start];
		const end = offsets[statement.end];
		const exported = statement.type === 'ExportNamedDeclaration';
		const node = exported && statement.declaration ? statement.declaration : statement;
		let owner: Syntax['scope']['statements'][number][2] = 'Skip';
		if (node.type === 'ImportDeclaration' || node.type === 'ExportAllDeclaration' || node.type === 'ExportNamedDeclaration') {
			if (node.attributes.length) {
				return;
			}
			const spec = specs.length;
			const typeOnly = node.type === 'ImportDeclaration' ? node.importKind === 'type' : node.exportKind === 'type';
			if (node.source) {
				const path = node.source.value;
				if (!path.isWellFormed()) {
					return;
				}
				segment(path);
				specs.push([path, typeOnly]);
				s.specs.push(path);
				if (!typeOnly && (node.type !== 'ImportDeclaration' || !node.specifiers.length)) {
					loads.push(spec);
				}
			}
			if (node.type === 'ImportDeclaration') {
				const ids: number[] = [];
				for (const item of node.specifiers) {
					let imported: Syntax['bindings'][number]['imported'];
					if (item.type === 'ImportSpecifier') {
						if (item.imported.type !== 'Identifier') {
							return;
						}
						imported = { Named: item.imported.name };
					} else {
						imported = item.type === 'ImportNamespaceSpecifier' ? 'Namespace' : 'Default';
					}
					origins.set(
						item.local.name,
						imported === 'Namespace' ? 'External' : { Import: { spec, name: imported === 'Default' ? 'default' : imported.Named } }
					);
					if (typeOnly || (item.type === 'ImportSpecifier' && item.importKind === 'type')) {
						continue;
					}
					if (!symbol(item.local, s.bindings.length)) {
						return;
					}
					ids.push(s.bindings.length);
					s.bindings.push({ spec, imported });
				}
				if (node.specifiers.length) {
					s.pending_imports.push([spec, ids]);
				}
			} else if (node.type === 'ExportAllDeclaration') {
				if (!typeOnly && node.exported) {
					if (node.exported.type !== 'Identifier') {
						return;
					}
					owner = { ReExports: [[node.exported.name, { Namespace: spec }]] };
				} else if (!typeOnly) {
					s.stars.push(spec);
				}
			} else {
				const targets: [string, ExportTarget][] = [];
				for (const item of node.specifiers) {
					if (item.local.type !== 'Identifier' || item.exported.type !== 'Identifier') {
						return;
					}
					const name = item.local.name;
					const alias = item.exported.name;
					if (node.source) {
						reexports.push([alias, [{ Import: { spec, name } }]]);
						if (!typeOnly && item.exportKind !== 'type') {
							targets.push([alias, { ReExport: { spec, name } }]);
						}
					} else {
						localTypes.push([alias, [name], true]);
						if (!typeOnly && item.exportKind !== 'type') {
							s.scope.local_exports.push([alias, name]);
						}
					}
				}
				owner = node.source ? { ReExports: targets } : 'ExportList';
			}
		} else if (node.type === 'TSInterfaceDeclaration' || node.type === 'TSTypeAliasDeclaration') {
			if (!typeSyntax(node)) {
				return;
			}
			const bases: string[] = [];
			if (node.type === 'TSInterfaceDeclaration') {
				for (const base of node.extends) {
					if (base.expression.type !== 'Identifier') {
						return;
					}
					bases.push(base.expression.name);
				}
			} else {
				const type = node.typeAnnotation;
				for (const part of type.type === 'TSIntersectionType' ? type.types : [type]) {
					if (part.type === 'TSTypeReference') {
						if (part.typeName.type !== 'Identifier') {
							return;
						}
						bases.push(part.typeName.name);
					}
				}
			}
			if (node.typeParameters && bases.length) {
				return;
			}
			locals.add(node.id.name);
			localTypes.push([node.id.name, bases, false]);
		} else if (node.type === 'TSEnumDeclaration' && !node.declare) {
			if (!symbol(node.id, null)) {
				return;
			}
			if (exported) {
				emit(statement, kind.exported);
			}
			emit(node, kind.enum);
			emit(node.id, kind.binding);
			emit(node.body, kind.enumBody);
			const members: Members = [];
			for (const item of node.body.members) {
				if (item.computed || item.id.type !== 'Identifier') {
					return;
				}
				emit(item, kind.enumMember);
				emit(item.id, kind.name);
				if (item.initializer && (item.initializer.type !== 'Literal' || item.initializer.value === null || !expression(item.initializer))) {
					return;
				}
				members.push([offsets[item.start], offsets[item.end], item.id.name, item.initializer ? 'Enum' : 'ImplicitEnum']);
			}
			owner = { Decl: [[node.id.name], exported, members] };
		} else if (node.type === 'VariableDeclaration' && node.kind === 'const' && !node.declare && node.declarations.length === 1) {
			const decl = node.declarations[0];
			if (decl.id.type !== 'Identifier' || !decl.init || !symbol(decl.id, null)) {
				return;
			}
			const annotation = decl.id.typeAnnotation;
			if (annotation) {
				if (!typeSyntax(annotation)) {
					return;
				}
				s.excluded.push([offsets[annotation.start], offsets[annotation.end]]);
			}
			if (exported) {
				emit(statement, kind.exported);
			}
			emit(node, kind.variable);
			emit(decl, kind.declarator);
			emit(decl.id, kind.binding);
			const members: Members = [];
			if (!expression(decl.init, members)) {
				return;
			}
			owner = { Decl: [[decl.id.name], exported, members] };
		} else if (node.type === 'ExportDefaultDeclaration') {
			emit(node, kind.default);
			if (!expression(node.declaration)) {
				return;
			}
			owner = { Decl: [['default'], true, []] };
		} else {
			return;
		}
		s.scope.statements.push([start, end, owner]);
	}
	// Lint strips parentheses from the AST. Runtime parentheses contribute to the hash.
	if (stream.length + bytes.length !== s.node_offset && program.tokens.some(t => t.value === '(')) {
		return;
	}
	for (const [name, bases, exported] of localTypes) {
		s.types.push([name, bases.map(base => origins.get(base) ?? (exported || locals.has(base) ? { Local: base } : 'External'))]);
	}
	s.types = s.types.concat(reexports);
	s.excluded.sort(([a], [b]) => a - b);
	return { specs, bindings: s.bindings, stars: s.stars, loads, result: extract(s, Buffer.concat([bytes, Buffer.from(stream)])) };
}

function capture({ sourceCode, filename }: Context): Visitor {
	return {
		Program(program) {
			const facts = analyze(sourceCode, program, JSON.parse(process.env.RIPPLE_POLICY!).aliases);
			if (facts) {
				const { rawJSON } = JSON as JSON & { rawJSON(value: string): unknown };
				writeFileSync(
					filename + '.json',
					JSON.stringify(facts, (_, value) => (typeof value === 'bigint' ? rawJSON(value.toString()) : value))
				);
			}
		}
	};
}

export default { meta: { name: 'ripple' }, rules: { capture: { create: capture } } };
