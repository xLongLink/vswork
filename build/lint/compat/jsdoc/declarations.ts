/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Comment, Context, CreateRule, ESTree, Visitor } from '@oxlint/plugins';

const tagNames = new Set([
	'abstract',
	'access',
	'alias',
	'async',
	'augments',
	'author',
	'borrows',
	'callback',
	'class',
	'classdesc',
	'constant',
	'constructs',
	'copyright',
	'default',
	'deprecated',
	'description',
	'enum',
	'event',
	'example',
	'exports',
	'external',
	'file',
	'fires',
	'function',
	'generator',
	'global',
	'hideconstructor',
	'ignore',
	'implements',
	'import',
	'inheritdoc',
	'inner',
	'instance',
	'interface',
	'internal',
	'kind',
	'lends',
	'license',
	'listens',
	'member',
	'memberof',
	'memberof!',
	'mixes',
	'mixin',
	'modifies',
	'module',
	'name',
	'namespace',
	'overload',
	'override',
	'package',
	'param',
	'private',
	'property',
	'protected',
	'public',
	'readonly',
	'requires',
	'returns',
	'satisfies',
	'see',
	'since',
	'static',
	'summary',
	'template',
	'this',
	'throws',
	'todo',
	'tutorial',
	'type',
	'typedef',
	'variation',
	'version',
	'yields',
	// Additional tags accepted by vscode.d.ts.
	'return',
	'hidden',
	'reference',
	'note'
]);
const exempt = new Set(['abstract', 'class', 'constructor', 'ignore', 'inheritdoc', 'interface', 'override', 'type', 'virtual']);

function isJSDoc(comment: Comment): boolean {
	return comment.type === 'Block' && comment.value.startsWith('*');
}

// Only block tag names are relevant here. A bare @ is invalid, and @param{T} names the tag "param".
function tagsOf(comment: Comment) {
	const tags = [];
	let fenced = false;
	for (const [index, line] of comment.value.split('\n').entries()) {
		const match = !fenced && /^[\s*]*@([^\s{/]*)(?=[\s{]|$)/.exec(line);
		if (match) {
			const name = match[1];
			const column = line.indexOf('@') + (index ? 0 : comment.loc.start.column + 2);
			const start = { line: comment.loc.start.line + index, column };
			tags.push({ name, loc: { start, end: { ...start, column: column + name.length + 1 } } });
		}
		if (line.includes('```') && line.split('```').length % 2 === 0) {
			fenced = !fenced;
		}
	}
	return tags;
}

export const checkTagNames: CreateRule = {
	meta: { type: 'problem', schema: [] },
	create(context: Context): Visitor {
		return {
			Program() {
				for (const comment of context.sourceCode.getAllComments()) {
					if (!isJSDoc(comment)) {
						continue;
					}
					for (const { name, loc } of tagsOf(comment)) {
						if (!tagNames.has(name)) {
							context.report({ node: comment, loc, message: `Invalid JSDoc tag @${name}.` });
						}
					}
				}
			}
		};
	}
};

// ESTree omits the parentheses that distinguish a wrapped type from a bare keyword.
function isWrapped(context: Context, type: ESTree.TSType): boolean {
	return context.sourceCode.getTokenBefore(type)?.value === '(';
}

function returnsValue(context: Context, type: ESTree.TSType): boolean {
	if (isWrapped(context, type)) {
		return true;
	}
	switch (type.type) {
		case 'TSVoidKeyword':
		case 'TSUndefinedKeyword':
		case 'TSNeverKeyword':
			return false;
		case 'TSTypePredicate':
			return !type.asserts;
		case 'TSTypeReference': {
			const value = type.typeArguments?.params[0];
			return type.typeName.type !== 'Identifier' || type.typeName.name !== 'Promise' || value?.type !== 'TSVoidKeyword' || isWrapped(context, value);
		}
		default:
			return true;
	}
}

export const requireReturns: CreateRule = {
	meta: { type: 'suggestion', schema: [] },
	create(context: Context): Visitor {
		return {
			TSDeclareFunction(node) {
				if (!node.returnType || !returnsValue(context, node.returnType.typeAnnotation)) {
					return;
				}
				const declaration = node.parent.type === 'ExportNamedDeclaration' || node.parent.type === 'ExportDefaultDeclaration' ? node.parent : node;
				const comment = context.sourceCode.getCommentsBefore(declaration).findLast(isJSDoc);
				if (!comment) {
					return;
				}
				const tags = tagsOf(comment);
				if (tags.some(tag => exempt.has(tag.name))) {
					return;
				}
				const returns = tags.filter(tag => tag.name === 'returns');
				if (!returns.length) {
					context.report({ node, message: 'Missing JSDoc `@returns` declaration for function.' });
				} else if (returns.length > 1) {
					context.report({ node: comment, loc: returns[1].loc, message: 'Duplicate `@returns` tags.' });
				}
			}
		};
	}
};
