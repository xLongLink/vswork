/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context, ESTree, Reference, Visitor } from '../lint/utils.ts';
import { writeFileSync } from 'node:fs';

// Runners have no declaration graph. Only their runtime dependencies and the
// property names they use participate in selection.
function capture({ sourceCode, filename }: Context): Visitor {
	const { aliases, loaders } = JSON.parse(process.env.RIPPLE_POLICY!) as { aliases: string[]; loaders: string[] };
	const imports: string[] = [];
	const dynamic: string[] = [];
	const paths: string[] = [];
	const names = new Set<string>();
	const excluded = new Set<ESTree.Node>();
	let supported = true;

	function runtime(node: ESTree.Node) {
		for (let current: ESTree.Node | null = node; current; current = current.parent) {
			if (excluded.has(current)) {
				return false;
			}
		}
		return true;
	}
	function exclude(node: ESTree.Node) {
		excluded.add(node);
	}
	function parenthesized(node: ESTree.Node) {
		const open = sourceCode.getTokenBefore(node);
		return open?.value === '(' && sourceCode.getTokenBefore(open)?.value === '(';
	}
	function valueReference(ref: Reference & { isValueReference?: boolean }) {
		if (ref.isValueReference === undefined) {
			supported = false;
		}
		for (let node: ESTree.Node | null = ref.identifier; node; node = node.parent) {
			if (
				node.type === 'TSTypeQuery' ||
				node.type === 'TSInterfaceDeclaration' ||
				node.type === 'TSTypeAliasDeclaration' ||
				(node.type === 'ClassDeclaration' && node.declare)
			) {
				return false;
			}
		}
		return ref.isValueReference;
	}
	function literal(node: ESTree.Node, value: string) {
		if (!runtime(node)) {
			return;
		}
		if (node.type === 'Literal' && /^[a-zA-Z_$][a-zA-Z0-9_$]{0,78}$/.test(value)) {
			names.add(value);
		}
		if (node.parent?.type === 'ImportExpression' && !parenthesized(node)) {
			return;
		}
		const size = Buffer.byteLength(value);
		if (
			size > 3 &&
			size < 240 &&
			(value.startsWith('./') || value.startsWith('../') || aliases.some(prefix => value.startsWith(prefix))) &&
			!/[\t\n\f\r *${]/.test(value)
		) {
			paths.push(value);
		}
	}
	return {
		Program(program) {
			for (const statement of program.body) {
				switch (statement.type) {
					case 'ImportDeclaration':
						exclude(statement);
						break;
					case 'ExportAllDeclaration':
						exclude(statement);
						break;
					case 'ExportNamedDeclaration':
						if (!statement.declaration || statement.exportKind === 'type') {
							exclude(statement);
						}
						break;
					case 'ExpressionStatement':
						if (typeof (statement as ESTree.Directive).directive === 'string') {
							exclude(statement);
						}
						break;
				}
			}
		},
		ImportDeclaration(node) {
			if (node.importKind === 'type') {
				return;
			}
			const loaded =
				!node.specifiers.length ||
				node.specifiers.some(spec => {
					if (spec.type === 'ImportSpecifier' && spec.importKind === 'type') {
						return false;
					}
					const [variable] = sourceCode.getDeclaredVariables(spec);
					if (!variable) {
						supported = false;
						return false;
					}
					return variable.references.some(valueReference);
				});
			if (loaded) {
				imports.push(node.source.value);
			}
		},
		ExportAllDeclaration(node) {
			if (node.exportKind !== 'type') {
				imports.push(node.source.value);
			}
		},
		ExportNamedDeclaration(node) {
			if (node.source && node.exportKind !== 'type') {
				imports.push(node.source.value);
			}
		},
		ImportExpression(node) {
			if (node.source.type === 'Literal' && typeof node.source.value === 'string' && runtime(node) && !parenthesized(node.source)) {
				dynamic.push(node.source.value);
			}
		},
		CallExpression(node) {
			let callee = node.callee;
			while (
				callee.type === 'TSNonNullExpression' ||
				callee.type === 'TSAsExpression' ||
				callee.type === 'TSSatisfiesExpression' ||
				callee.type === 'TSInstantiationExpression'
			) {
				callee = callee.expression;
			}
			const name =
				callee.type === 'Identifier'
					? callee.name
					: callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier'
						? callee.property.name
						: undefined;
			const arg = node.arguments[0];
			if (
				name &&
				arg?.type === 'Literal' &&
				typeof arg.value === 'string' &&
				runtime(node) &&
				!parenthesized(arg) &&
				!(callee.type === 'Identifier' && (name === 'test' || name === 'it')) &&
				((callee.type === 'Identifier' && name === 'require') || loaders.includes(name))
			) {
				dynamic.push(arg.value);
			}
		},
		MemberExpression(node) {
			if (!node.computed && node.property.type === 'Identifier' && runtime(node)) {
				names.add(node.property.name);
			}
		},
		Property(node) {
			if (node.parent.type === 'ObjectPattern' && !node.computed && runtime(node)) {
				if (node.key.type === 'Identifier') {
					names.add(node.key.name);
				} else if (node.key.type === 'Literal') {
					names.add(String(node.key.value));
				}
			}
		},
		Literal(node) {
			if (typeof node.value === 'string') {
				literal(node, node.value);
			}
		},
		TemplateLiteral(node) {
			if (!node.expressions.length) {
				literal(node, node.quasis[0].value.cooked ?? '');
			}
		},
		TSTypeAnnotation: exclude,
		TSTypeParameterDeclaration: exclude,
		TSTypeParameterInstantiation: exclude,
		TSInterfaceDeclaration: exclude,
		TSTypeAliasDeclaration: exclude,
		TSClassImplements: exclude,
		TSIndexSignature: exclude,
		TSDeclareFunction: exclude,
		Decorator() {
			// The lint AST folds decorators into their declarations, changing ownership.
			supported = false;
		},
		ClassDeclaration(node) {
			if (node.declare) {
				exclude(node);
			}
		},
		VariableDeclaration(node) {
			if (node.declare) {
				exclude(node);
			}
		},
		TSEnumDeclaration(node) {
			if (node.declare) {
				exclude(node);
			}
		},
		PropertyDefinition(node) {
			if (node.declare) {
				exclude(node);
			}
		},
		TSAbstractPropertyDefinition: exclude,
		TSModuleDeclaration(node) {
			if (node.declare || node.kind === 'global' || node.id.type === 'Literal') {
				exclude(node);
			}
		},
		TSAsExpression(node) {
			exclude(node.typeAnnotation);
		},
		TSSatisfiesExpression(node) {
			exclude(node.typeAnnotation);
		},
		TSTypeAssertion(node) {
			exclude(node.typeAnnotation);
		},
		'Program:exit'() {
			if (supported) {
				writeFileSync(filename + '.json', JSON.stringify({ specs: [...imports, ...dynamic, ...paths], names: [...names] }));
			}
		}
	};
}

export default { meta: { name: 'ripple' }, rules: { capture: { create: capture } } };
