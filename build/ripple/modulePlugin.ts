/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { writeFileSync } from 'node:fs';
import type { Context, ESTree, Visitor } from '../lint/utils.ts';
import { extract, type Member, type Root, type Syntax } from './facts.ts';
import type { ExportTarget, Origin } from './graph.ts';
import { moduleReferences } from './runnerPlugin.ts';

// These tags are part of Ripple's declaration hash format (OXC 0.155 AstType).
const kind = {
	name: 1,
	reference: 2,
	binding: 3,
	this: 5,
	array: 6,
	object: 8,
	property: 9,
	member: 14,
	call: 16,
	new: 17,
	unary: 22,
	binary: 23,
	logical: 25,
	conditional: 26,
	assign: 27,
	super: 35,
	await: 36,
	variable: 42,
	declarator: 43,
	expression: 45,
	return: 54,
	throw: 59,
	function: 69,
	parameters: 70,
	parameter: 71,
	body: 73,
	class: 76,
	classBody: 77,
	method: 78,
	field: 79,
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

type Policy = Pick<Syntax, 'aliases' | 'pure'> & { loaders: string[] };

function analyze(source: Context['sourceCode'], program: ESTree.Program, { aliases, pure, loaders }: Policy) {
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
		pure,
		specs: [],
		bindings: [],
		pending_imports: [],
		stars: [],
		contexts: [],
		variables: [],
		false_consts: [],
		operations: [],
		debug: process.env.RIPPLE_EFFECT_DEBUG !== undefined,
		excluded: [],
		source_size: bytes.length,
		node_offset: bytes.length + stream.length
	};
	const loads: number[] = [];
	const specs: [string, boolean][] = [];
	const origins = new Map<string, Origin>();
	const localTypes: [name: string, bases: string[], exported: boolean][] = [];
	const classes: [index: number, interfaces: string[], parent: ESTree.IdentifierReference | null][] = [];
	const locals = new Set<string>();
	const reexports: Syntax['types'] = [];
	const resolved = new Map<number, number>();
	for (const [id, uses] of refs) {
		for (const ref of uses) {
			resolved.set(ref.identifier.start, id);
		}
	}
	let context = 0;
	let parentheses = 0;
	const parameters = new Map<string, number>();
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
		s.variables.push([id.start, id.parent.type === 'VariableDeclarator', false, id.parent.type === 'FunctionDeclaration']);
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
	function annotation(node?: ESTree.Node | null) {
		if (!node) {
			return true;
		}
		s.excluded.push([offsets[node.start], offsets[node.end]]);
		return typeSyntax(node);
	}
	function functionBody(fn: ESTree.Function) {
		if (!fn.body || fn.declare || !annotation(fn.typeParameters) || !annotation(fn.returnType)) {
			return false;
		}
		emit(fn, kind.function);
		if (fn.id) {
			emit(fn.id, kind.binding);
		}
		const open = source.getFirstToken(fn, { filter: t => t.value === '(' });
		if (!open || open.start >= fn.body.start) {
			return false;
		}
		parentheses++;
		emit(open, kind.parameters);
		for (const param of fn.params) {
			if (param.type !== 'Identifier' || param.name === 'this' || param.decorators?.length || !annotation(param.typeAnnotation)) {
				return false;
			}
			parameters.set(param.name, param.start);
			emit(param, kind.parameter);
			emit(param, kind.binding);
		}
		context = s.contexts.push([0, { Function: [false, false] }]);
		emit(fn.body, kind.body);
		for (const stmt of fn.body.body) {
			if (stmt.type === 'ExpressionStatement' && !stmt.directive) {
				emit(stmt, kind.expression);
				if (!expression(stmt.expression)) {
					return false;
				}
			} else if (stmt.type === 'ReturnStatement' || stmt.type === 'ThrowStatement') {
				emit(stmt, stmt.type === 'ReturnStatement' ? kind.return : kind.throw);
				if (stmt.argument && !expression(stmt.argument)) {
					return false;
				}
			} else {
				return false;
			}
		}
		parameters.clear();
		context = 0;
		return true;
	}
	function root(node: ESTree.Node): Root {
		if (node.type === 'Identifier') {
			const id = resolved.get(node.start) ?? parameters.get(node.name);
			return [id === undefined ? { Global: node.name } : { Symbol: id }, null, true, false];
		}
		if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') {
			return [root(node.object)[0], node.property.name, false, false];
		}
		const value =
			node.type === 'ThisExpression' ||
			node.type === 'NewExpression' ||
			node.type === 'ObjectExpression' ||
			node.type === 'ArrayExpression' ||
			(node.type === 'Literal' && (typeof node.value === 'string' || typeof node.value === 'number'));
		return [value ? 'Value' : 'Unknown', null, false, false];
	}
	function expression(node: ESTree.Node, members?: Member[]): boolean {
		const start = offsets[node.start];
		const end = offsets[node.end];
		switch (node.type) {
			case 'Super':
				emit(node, kind.super);
				s.scope.receivers.push([start, null]);
				return true;
			case 'AssignmentExpression': {
				const target = node.left;
				if (target.type !== 'MemberExpression' || target.computed || target.property.type !== 'Identifier') {
					return false;
				}
				const object = root(target.object);
				object[1] = target.property.name;
				s.operations.push([start, end, context, { kind: 'Write', object }]);
				emit(node, kind.assign);
				return expression(target) && expression(node.right);
			}
			case 'ThisExpression':
				emit(node, kind.this);
				s.scope.receivers.push([
					start,
					node.parent.type === 'MemberExpression' && node.parent.property.type === 'Identifier' ? node.parent.property.name : null
				]);
				return true;
			case 'UnaryExpression':
			case 'AwaitExpression':
				if (node.type === 'AwaitExpression') {
					s.operations.push([start, end, context, { kind: 'Await' }]);
				} else if (node.operator === 'delete') {
					return false;
				}
				emit(node, node.type === 'AwaitExpression' ? kind.await : kind.unary);
				return expression(node.argument);
			case 'BinaryExpression':
			case 'LogicalExpression':
				emit(node, node.type === 'BinaryExpression' ? kind.binary : kind.logical);
				return expression(node.left) && expression(node.right);
			case 'ConditionalExpression':
				emit(node, kind.conditional);
				return expression(node.test) && expression(node.consequent) && expression(node.alternate);
			case 'CallExpression':
			case 'NewExpression': {
				const callee = node.callee;
				if (
					(callee.type !== 'Identifier' && callee.type !== 'MemberExpression' && callee.type !== 'Super') ||
					!annotation(node.typeArguments) ||
					node.arguments.some(a => a.type === 'TSAsExpression' || a.type === 'TSSatisfiesExpression')
				) {
					return false;
				}
				const args = node.arguments.map(root);
				const target = root(callee);
				let wrapped: Member[] | undefined;
				if (node.type === 'NewExpression') {
					if (source.getLastToken(node)?.value !== ')') {
						return false;
					}
					emit(node, kind.new);
					s.operations.push([start, end, context, { kind: 'New', callee: target, arguments: args }]);
				} else {
					const object = callee.type === 'MemberExpression' ? callee.object : null;
					const name = callee.type === 'Identifier' ? callee.name : object?.type === 'Identifier' ? object.name : null;
					const method = target[1];
					if ((!object && (name === 'test' || name === 'it' || name === 'require')) || loaders.includes(method ?? name ?? '')) {
						return false;
					}
					const base = target[0];
					const receiver = object?.type === 'ThisExpression' ? 'This' : typeof base === 'object' && base.Symbol !== undefined ? base : null;
					const first = node.arguments[0];
					if (members && name && args.length === 1 && first.type === 'ObjectExpression') {
						members.push([start, end, name, { Wrapper: method }]);
						wrapped = members;
					}
					emit(node, kind.call);
					s.operations.push([
						start,
						end,
						context,
						{
							kind: 'Call',
							callee: target,
							arguments: args,
							name,
							method,
							receiver: object && root(object),
							member: method && receiver ? [receiver, method] : null,
							literal: first?.type === 'ObjectExpression' || first?.type === 'ArrayExpression'
						}
					]);
				}
				parentheses++;
				return expression(callee) && node.arguments.every(a => expression(a, wrapped));
			}
			case 'TSAsExpression':
			case 'TSSatisfiesExpression':
				if (!typeSyntax(node.typeAnnotation) || !expression(node.expression, members)) {
					return false;
				}
				s.excluded.push([offsets[node.expression.end], offsets[node.end]]);
				return true;
			case 'Identifier': {
				emit(node, kind.reference);
				const symbol = resolved.get(node.start);
				if (symbol !== undefined && !context) {
					const p = node.parent;
					const argument = (p.type === 'CallExpression' || p.type === 'NewExpression') && p.callee !== node;
					s.operations.push([start, end, context, { kind: 'Read', symbol, value: true, argument }]);
				}
				return true;
			}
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
					(node.object.type !== 'Identifier' && node.object.type !== 'ThisExpression') ||
					(node.object.type === 'Identifier' && ['globalThis', 'self', 'window'].includes(node.object.name))
				) {
					return false;
				}
				emit(node, kind.member);
				expression(node.object);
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
		} else if (node.type === 'ExpressionStatement' && !node.directive) {
			emit(node, kind.expression);
			if (!expression(node.expression)) {
				return;
			}
			owner = 'Init';
		} else if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') {
			if (!node.id || !symbol(node.id, null)) {
				return;
			}
			if (exported) {
				emit(statement, kind.exported);
			}
			const members: Member[] = [];
			if (node.type === 'FunctionDeclaration') {
				if (!functionBody(node)) {
					return;
				}
			} else if (node.type === 'ClassDeclaration') {
				if (node.declare || node.decorators.length || !annotation(node.typeParameters) || !annotation(node.superTypeArguments)) {
					return;
				}
				emit(node, kind.class);
				emit(node.id, kind.binding);
				const parent = node.superClass;
				if (parent) {
					if (parent.type !== 'Identifier') {
						return;
					}
					s.operations.push([offsets[node.start], end, 0, { kind: 'Extends', base: root(parent) }]);
					expression(parent);
				}
				const interfaces: string[] = [];
				for (const item of node.implements ?? []) {
					if (item.expression.type !== 'Identifier' || !annotation(item)) {
						return;
					}
					interfaces.push(item.expression.name);
				}
				if (parent || interfaces.length) {
					classes.push([s.scope.statements.length, interfaces, parent]);
				}
				localTypes.push([node.id.name, parent ? [...interfaces, parent.name] : interfaces, false]);
				emit(node.body, kind.classBody);
				for (const item of node.body.body) {
					if (
						(item.type !== 'MethodDefinition' && item.type !== 'PropertyDefinition') ||
						item.decorators.length ||
						item.computed ||
						item.key.type !== 'Identifier'
					) {
						return;
					}
					emit(item, item.type === 'MethodDefinition' ? kind.method : kind.field);
					emit(item.key, kind.name);
					if (item.type === 'MethodDefinition') {
						if (!functionBody(item.value)) {
							return;
						}
						if (item.kind !== 'constructor') {
							members.push([offsets[item.start], offsets[item.end], item.key.name, item.static ? 'Static' : 'Instance']);
						}
					} else if (item.type === 'PropertyDefinition') {
						if (item.declare || !annotation(item.typeAnnotation)) {
							return;
						}
						if (item.static) {
							members.push([offsets[item.start], offsets[item.end], item.key.name, 'StaticField']);
						} else {
							context = s.contexts.push([0, 'Field']);
						}
						if (item.value && !expression(item.value)) {
							return;
						}
						context = 0;
					}
				}
			}
			owner = { Decl: [[node.id.name], exported, members] };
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
			const members: Member[] = [];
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
			if (!annotation(decl.id.typeAnnotation)) {
				return;
			}
			if (exported) {
				emit(statement, kind.exported);
			}
			emit(node, kind.variable);
			emit(decl, kind.declarator);
			emit(decl.id, kind.binding);
			const members: Member[] = [];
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
	if (stream.length + bytes.length !== s.node_offset && program.tokens.filter(t => t.value === '(').length !== parentheses) {
		return;
	}
	function origin(base: string, exported = false): Origin {
		return origins.get(base) ?? (exported || locals.has(base) ? { Local: base } : 'External');
	}
	for (const [name, bases, exported] of localTypes) {
		s.types.push([name, bases.map(base => origin(base, exported))]);
	}
	for (const [index, interfaces, parent] of classes) {
		const id = parent ? resolved.get(parent.start) : undefined;
		s.classes.push([index, interfaces.map(name => origin(name)), parent && [origin(parent.name), id === undefined ? null : [id, null]]]);
	}
	s.types = s.types.concat(reexports);
	s.excluded.sort(([a], [b]) => a - b);
	return { specs, bindings: s.bindings, stars: s.stars, loads, result: extract(s, Buffer.concat([bytes, Buffer.from(stream)])) };
}

function capture({ sourceCode, filename }: Context): Visitor {
	return {
		Program(program) {
			const facts = analyze(sourceCode, program, JSON.parse(process.env.RIPPLE_POLICY!));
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
