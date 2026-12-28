/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context, Diagnostic, Options, Plugin } from '@oxlint/plugins';
import { basename } from 'node:path';
import local from '../index.ts';
import eslint from '../compat/eslintJs.ts';
import header from '../compat/header.ts';
import jsdoc from '../compat/jsdoc.ts';
import typescript from '../compat/typescriptEslintJs.ts';

const rules: Plugin['rules'] = { ...local.rules, ...eslint.rules, ...header.rules, ...jsdoc.rules, ...typescript.rules };

export default {
	meta: { name: 'fixture' },
	rules: {
		check: {
			meta: { fixable: 'code', schema: false },
			create(context: Context) {
				const fixtures = context.options[0] as Record<string, { rule: string; filename: string; options: Options }>;
				const { rule, filename, options } = fixtures[basename(context.filename)];
				const implementation = rules[rule];
				if (!implementation?.create) {
					throw new Error(`Unknown rule ${rule}`);
				}
				// The CLI normally discards message IDs and interpolation data when formatting reports.
				const report = ({ message, messageId, data, ...diagnostic }: Diagnostic) => {
					const template = message ?? implementation.meta?.messages?.[messageId!];
					if (!template) {
						throw new Error(`Unknown message ${messageId}`);
					}
					const text = template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => {
						if (!data || !Object.hasOwn(data, key)) {
							throw new Error(`Missing ${key} in ${template}`);
						}
						return String(data[key]);
					});
					if (diagnostic.fix && !implementation.meta?.fixable) {
						throw new Error(`${rule} must declare meta.fixable`);
					}
					context.report({ ...diagnostic, message: JSON.stringify({ message: text, messageId, data, fix: !!diagnostic.fix }) });
				};
				return implementation.create(
					Object.create(context, {
						filename: { value: filename },
						physicalFilename: { value: filename },
						options: { value: options },
						report: { value: report }
					})
				);
			}
		}
	}
} satisfies Plugin;
