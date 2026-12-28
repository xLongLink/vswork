/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Globals, Options } from '@oxlint/plugins';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { before, suite, test } from 'node:test';

export interface ExpectedError {
	message?: string;
	messageId?: string;
	data?: Record<string, unknown>;
	line?: number;
	column?: number;
	endLine?: number;
	endColumn?: number;
}

interface Fixture {
	name?: string;
	code: string;
	filename?: string;
	options?: Options;
	languageOptions?: { globals: Globals };
	errors?: ExpectedError[];
	output?: string | null;
}

interface Diagnostic {
	filename: string;
	message: string;
	code: string;
	labels: { span: { offset: number; length: number; line: number; column: number } }[];
}

function lint(rule: string, cases: Fixture[], extension: string) {
	const dir = mkdtempSync(join(tmpdir(), 'lint-'));
	try {
		const fixtures: Record<string, unknown> = {};
		const overrides: { files: string[]; globals: Globals }[] = [];
		const files = cases.map(({ code, filename = `input.${extension}`, options = [], languageOptions }, index) => {
			const file = `${index}.${filename.endsWith('.ts') ? 'ts' : extension}`;
			fixtures[file] = { rule, filename, options };
			if (languageOptions) {
				overrides.push({ files: [file], globals: languageOptions.globals });
			}
			writeFileSync(join(dir, file), code);
			return file;
		});
		writeFileSync(
			join(dir, 'config.json'),
			JSON.stringify({
				categories: { correctness: 'off' },
				jsPlugins: [{ name: 'fixture', specifier: join(import.meta.dirname, 'fixturePlugin.ts') }],
				rules: { 'fixture/check': ['warn', fixtures] },
				overrides
			})
		);
		const run = (args: string[]) =>
			JSON.parse(
				execFileSync(process.execPath, ['lint', '--no-script', '-c', 'config.json', '--format', 'json', ...args], {
					cwd: dir,
					encoding: 'utf8',
					stdio: 'pipe'
				})
			);
		const result = run(files);
		assert.equal(result.number_of_files, cases.length);
		const diagnostics = Map.groupBy<string, Diagnostic>(result.diagnostics, d => basename(d.filename));
		const fixable = files.filter(file => diagnostics.get(file)?.some(d => JSON.parse(d.message).fix));
		if (fixable.length) {
			run(['--fix', ...fixable]);
		}
		return files.map((file, index) => {
			const errors = (diagnostics.get(file) ?? [])
				.sort((a, b) => a.labels[0].span.offset - b.labels[0].span.offset)
				.map(d => {
					assert.equal(d.code, 'fixture(check)', d.message);
					const { offset, length, line, column } = d.labels[0].span;
					const lines = Buffer.from(cases[index].code)
						.subarray(0, offset + length)
						.toString()
						.split('\n');
					return { ...JSON.parse(d.message), line, column: column - 1, endLine: lines.length, endColumn: lines.at(-1)!.length };
				});
			return { errors, output: readFileSync(join(dir, file), 'utf8') };
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

interface RuleCases {
	valid: (string | Fixture)[];
	invalid: (Fixture & { errors: ExpectedError[] })[];
	description?: string;
}

export function testRule(rule: string, { valid, invalid, description }: RuleCases, extension = 'ts') {
	const cases = [...valid.map(value => (typeof value === 'string' ? { code: value } : value)), ...invalid];
	let results: ReturnType<typeof lint>;
	suite(description ?? rule, () => {
		before(() => {
			results = lint(rule, cases, extension);
		});
		cases.forEach((fixture, index) => {
			test(fixture.name ?? fixture.code, () => {
				const { errors, output } = results[index];
				assert.equal(errors.length, fixture.errors?.length ?? 0, JSON.stringify(errors));
				fixture.errors?.forEach((expected, i) => {
					for (const [key, value] of Object.entries(expected)) {
						assert.deepEqual(errors[i][key], value, key);
					}
				});
				assert.equal(output, fixture.output ?? fixture.code);
			});
		});
	});
}
