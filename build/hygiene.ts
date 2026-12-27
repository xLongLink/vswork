/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import cp from 'child_process';
import { Readable } from 'stream';
import { through, merge } from './lib/streams.ts';
import fs from 'fs';
import pall from 'p-all';
import path from 'path';
import VinylFile from 'vinyl';
import vfs from 'vinyl-fs';
import { all, copyrightFilter, indentationFilter, lintFilter, stylelintFilter, tsFormattingFilter, unicodeFilter } from './filters.ts';
import { checkNoNewJavaScriptFiles, createGlobFilter } from './lib/changedFiles.ts';
import { checkFormatting } from './lib/formatter.ts';
import { oxlint } from './oxlint.ts';
import stylelintStream from './stylelint.ts';

const copyrightHeaderLines = [
	'/*---------------------------------------------------------------------------------------------',
	' *  Copyright (c) Microsoft Corporation. All rights reserved.',
	' *  Licensed under the MIT License. See License.txt in the project root for license information.',
	' *--------------------------------------------------------------------------------------------*/',
];

interface VinylFileWithLines extends VinylFile {
	__lines: string[];
}

function filter(globs: readonly string[]) {
	const matches = createGlobFilter(globs, false);
	return through(function (file: VinylFile) {
		if (matches(file.relative)) {
			this.emit('data', file);
		}
	});
}

export function hygieneFiles(files: readonly string[]): NodeJS.ReadableStream {
	return files.length ? vfs.src([...files], { base: '.', follow: true, allowEmpty: true }).pipe(filter(all)) : Readable.from([]);
}

/**
 * Main hygiene function that runs checks on files
 */
export function hygiene(some: NodeJS.ReadableStream | string[] | undefined, runOxlint = true, staged = false): NodeJS.ReadWriteStream {
	const started = Date.now();
	const requestedPaths = Array.isArray(some) ? some : undefined;
	const scope = requestedPaths ? `${requestedPaths.length} requested path${requestedPaths.length === 1 ? '' : 's'}` : some ? 'provided file stream' : 'full repository';
	console.log(`Starting hygiene (${scope})...`);
	let errorCount = 0;

	const checkedFiles = new Set<string>();
	const productJson = through(function (file: VinylFile) {
		if (!file.stat || file.stat.isDirectory()) {
			return;
		}
		if (file.relative !== 'product.json' || process.env['BUILD_SOURCEVERSION']) {
			this.emit('data', file);
			return;
		}
		checkedFiles.add(file.relative);
		const product = JSON.parse(file.contents!.toString('utf8'));

		if (product.extensionsGallery && product.extensionsGallery.serviceUrl !== 'https://open-vsx.org/vscode/gallery') {
			console.error('product.json: Expected the Open VSX extension gallery');
			errorCount++;
		}

		this.emit('data', file);
	});

	const checkUnicode = createGlobFilter(unicodeFilter, false);
	const unicode = through(function (file: VinylFileWithLines) {
		if (!checkUnicode(file.relative)) {
			this.emit('data', file);
			return;
		}
		checkedFiles.add(file.relative);
		const lines = file.contents!.toString('utf8').split(/\r\n|\r|\n/);
		file.__lines = lines;
		const allowInComments = lines.some(line => /allow-any-unicode-comment-file/.test(line));
		let skipNext = false;
		lines.forEach((line, i) => {
			if (/allow-any-unicode-next-line/.test(line)) {
				skipNext = true;
				return;
			}
			if (skipNext) {
				skipNext = false;
				return;
			}
			// If unicode is allowed in comments, trim the comment from the line
			if (allowInComments) {
				if (line.match(/\s+(\*)/)) { // Naive multi-line comment check
					line = '';
				} else {
					const index = line.indexOf('//');
					line = index === -1 ? line : line.substring(0, index);
				}
			}
			// Please do not add symbols that resemble ASCII letters!
			// eslint-disable-next-line no-misleading-character-class
			const m = /([^\t\n\r\x20-\x7E⊃⊇✔︎✓🎯🧪✍️⚠️🛑🔴🚗🚙🚕🎉✨❗⇧⌥⌘×÷¦⋯…↑↓￫→←↔⟷—·•●◆▼⟪⟫┌└├⏎↩√φ]+)/g.exec(line);
			if (m) {
				console.error(
					file.relative + `(${i + 1},${m.index + 1}): Unexpected unicode character: "${m[0]}" (charCode: ${m[0].charCodeAt(0)}). To suppress, use // allow-any-unicode-next-line`
				);
				errorCount++;
			}
		});

		this.emit('data', file);
	});

	const indentation = through(function (file: VinylFileWithLines) {
		const lines = file.__lines || file.contents!.toString('utf8').split(/\r\n|\r|\n/);
		file.__lines = lines;

		lines.forEach((line, i) => {
			if (/^\s*$/.test(line)) {
				// empty or whitespace lines are OK
			} else if (/^[\t]*[^\s]/.test(line)) {
				// good indent
			} else if (/^[\t]* \*/.test(line)) {
				// block comment using an extra space
			} else if (file.extname === '.ts' && /^\t+  \S/.test(line)) {
				// Bun aligns multiline unions and conditional expressions after the operator.
			} else {
				console.error(
					file.relative + '(' + (i + 1) + ',1): Bad whitespace indentation'
				);
				errorCount++;
			}
		});

		this.emit('data', file);
	});

	const copyrights = through(function (file: VinylFileWithLines) {
		const lines = file.__lines;

		const spdx = file.relative === 'Makefile' ? '# SPDX-License-Identifier: MIT' : '/* SPDX-License-Identifier: MIT */';
		if (lines[0] !== spdx && !copyrightHeaderLines.every((line, i) => lines[i] === line)) {
			console.error(file.relative + ': Missing or invalid MIT license header');
			errorCount++;
		}

		this.emit('data', file);
	});

	const formatPaths: string[] = [];
	const formatting = through(function (file: VinylFile) {
		const name = file.relative.replace(/\\/g, '/');
		if (staged && file.isBuffer() && !file.contents.equals(fs.readFileSync(file.path))) {
			if (!checkFormatting([name], file.contents)) {
				console.error(`Run bun fmt on the staged contents of ${name}`);
				errorCount++;
			}
		} else {
			formatPaths.push(name);
		}
		this.emit('data', file);
	}, function () {
		if (!checkFormatting(formatPaths)) {
			console.error('Run bun run format to fix formatting.');
			errorCount++;
		}
		this.emit('end');
	});

	const input = Array.isArray(some) ? hygieneFiles(some) : some ?? vfs.src([...all], { base: '.', follow: true, allowEmpty: true });
	const sourceFilter = filter([
		'**',
		'!**/*.{snap,snap.actual,patch}',
		'!**/yarn.lock',
		'!**/*.{pdf,pptx,xlsx,dxf,ecproj,fcproj}',
		'!**/*.*craft',
	]);
	const trackCheckedFile = () => through(function (file: VinylFile) {
		checkedFiles.add(file.relative);
		this.emit('data', file);
	});

	const result = input
		.pipe(sourceFilter)
		.pipe(productJson)
		.pipe(unicode)
		.pipe(filter(indentationFilter))
		.pipe(trackCheckedFile())
		.pipe(indentation)
		.pipe(filter(copyrightFilter))
		.pipe(trackCheckedFile())
		.pipe(copyrights);

	const streams: NodeJS.ReadWriteStream[] = [
		result.pipe(filter(tsFormattingFilter)).pipe(trackCheckedFile()).pipe(formatting)
	];

	if (runOxlint) {
		// oxlint lints files on disk, so it runs once on all of their paths
		const lintPaths: string[] = [];
		streams.push(
			result
				.pipe(filter(lintFilter))
				.pipe(trackCheckedFile())
				.pipe(through(function (file: VinylFile) {
					lintPaths.push(file.relative.replace(/\\/g, '/'));
					this.emit('data', file);
				}, async function () {
					try {
						if (lintPaths.length) {
							errorCount += await oxlint(lintPaths);
						}
						this.emit('end');
					} catch (error) {
						this.emit('error', error);
					}
				}))
		);
	}

	streams.push(
		result.pipe(filter(stylelintFilter)).pipe(trackCheckedFile()).pipe(stylelintStream(((message: string, isError: boolean) => {
			if (isError) {
				console.error(message);
				errorCount++;
			} else {
				console.warn(message);
			}
		}), false, false))
	);

	let count = 0;
	return merge(...streams).pipe(
		through(
			function (data: unknown) {
				count++;
				if (process.env['TRAVIS'] && count % 10 === 0) {
					process.stdout.write('.');
				}
				this.emit('data', data);
			},
			function () {
				process.stdout.write('\n');
				console.log(`Hygiene checked ${checkedFiles.size} file${checkedFiles.size === 1 ? '' : 's'} in ${Date.now() - started}ms.`);
				if (requestedPaths && checkedFiles.size === 0) {
					this.emit('error', `No hygiene-eligible files matched the requested paths: ${requestedPaths.join(', ')}`);
				} else if (errorCount > 0) {
					this.emit('error', `Hygiene failed with ${errorCount} errors. Check build/hygiene.ts.`);
				} else {
					this.emit('end');
				}
			}
		)
	);
}

function createGitIndexVinyls(paths: string[]): Promise<VinylFile[]> {
	const repositoryPath = process.cwd();

	const fns = paths.map((relativePath) => () =>
		new Promise<VinylFile | null>((c, e) => {
			const fullPath = path.join(repositoryPath, relativePath);

			fs.stat(fullPath, (err, stat) => {
				if (err && err.code === 'ENOENT') {
					// ignore deletions
					return c(null);
				} else if (err) {
					return e(err);
				}

				cp.exec(
					process.platform === 'win32' ? `git show :${relativePath}` : `git show ':${relativePath}'`,
					{ maxBuffer: Math.max(stat.size * 2, 1024 * 1024), encoding: 'buffer' },
					(err, out) => {
						if (err) {
							return e(err);
						}

						c(new VinylFile({
							path: fullPath,
							base: repositoryPath,
							contents: out,
							stat: stat,
						}));
					}
				);
			});
		})
	);

	return pall(fns, { concurrency: 4 }).then((r) => r.filter((p): p is VinylFile => !!p));
}

// this allows us to run hygiene as a git pre-commit hook
if (import.meta.main) {
	process.on('unhandledRejection', (reason: unknown, p: Promise<any>) => {
		console.log('Unhandled Rejection at: Promise', p, 'reason:', reason);
		process.exit(1);
	});

	if (process.argv.length > 2) {
		hygiene(process.argv.slice(2)).on('error', (err: Error) => {
			console.error();
			console.error(err);
			process.exit(1);
		});
	} else {
		checkNoNewJavaScriptFiles();
		cp.exec(
			'git diff --cached --name-only',
			{ maxBuffer: 2000 * 1024 },
			(err, out) => {
				if (err) {
					console.error();
					console.error(err);
					process.exit(1);
				}

				const some = out.split(/\r?\n/).filter((l) => !!l);

				if (some.length > 0) {
					console.log(`Reading ${some.length} git index version${some.length === 1 ? '' : 's'}...`);

					// oxlint lints the files on disk rather than their staged versions
					const unstaged = new Set(cp.execSync('git diff --name-only', { encoding: 'utf8', maxBuffer: 2000 * 1024 }).split(/\r?\n/));
					const partiallyStaged = some.filter(file => unstaged.has(file) && /\.[cm]?[jt]sx?$/.test(file));
					if (partiallyStaged.length > 0) {
						console.warn(`oxlint checks the unstaged changes of these files too: ${partiallyStaged.join(', ')}`);
					}

					createGitIndexVinyls(some)
						.then(
							(vinyls) => {
								return new Promise<void>((c, e) =>
									hygiene(Readable.from(vinyls).pipe(filter(all)), true, true)
										.on('end', () => c())
										.on('error', e)
								);
							}
						)
						.catch((err: Error) => {
							console.error();
							console.error(err);
							process.exit(1);
						});
				} else {
					console.error('No staged files found. Pass file paths to check unstaged files.');
					process.exit(1);
				}
			}
		);
	}
}
