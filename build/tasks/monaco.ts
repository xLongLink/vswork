/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { stageSources } from '../client/transpile.ts';
import { BuildFile as File, readFiles, writeFiles } from '../lib/buildFiles.ts';
import { filter } from '../lib/fileTransforms.ts';
import { licenseSection } from '../lib/licenses.ts';
import { Readable } from 'node:stream';
import path from 'path';
import * as util from '../lib/util.ts';
import { getVersion } from '../lib/getVersion.ts';
import * as task from '../lib/task.ts';
import { through, merge } from '../lib/streams.ts';
import * as i18n from '../lib/i18n.ts';
import * as standalone from '../lib/standalone.ts';
import { applyMonacoConditionals } from '../lib/monacoConditionals.ts';
import * as compilation from '../lib/compilation.ts';
import * as monacoapi from '../lib/monaco-api.ts';
import * as fs from 'fs';
import { checkMonaco } from '../client/compile.ts';
import monacoPackage from '../monaco/package.json' with { type: 'json' };
import rootPackage from '../../package.json' with { type: 'json' };

const root = path.resolve(import.meta.dirname, '../..');
const standaloneEnumsPath = path.join(root, 'src/editor/src/common/standalone/standaloneEnums.ts');
const sha1 = getVersion(root);
const semver = monacoPackage.version;
const headerVersion = semver + '(' + sha1 + ')';

const BUNDLED_FILE_HEADER = [
	'/*!-----------------------------------------------------------',
	' * Copyright (c) Microsoft Corporation. All rights reserved.',
	' * Version: ' + headerVersion,
	' * Released under the MIT license',
	' * https://github.com/microsoft/vscode/blob/main/LICENSE.txt',
	' *-----------------------------------------------------------*/',
	''
].join('\n');

const extractEditorSrcTask = task.define('extract-editor-src', () => {
	// Ensure codicon.ttf is copied from node_modules (needed when node_modules is cached and postinstall doesn't run)
	const codiconSource = path.join(root, 'node_modules', '@vscode', 'codicons', 'dist', 'codicon.ttf');
	const codiconDest = path.join(root, 'src', 'core', 'src', 'browser', 'ui', 'codicons', 'codicon', 'codicon.ttf');
	if (fs.existsSync(codiconSource)) {
		fs.mkdirSync(path.dirname(codiconDest), { recursive: true });
		fs.copyFileSync(codiconSource, codiconDest);
	}

	const apiusages = monacoapi.execute().usageContent;
	const extrausages = fs.readFileSync(path.join(root, 'build', 'monaco', 'monaco.usage.recipe')).toString();
	standalone.extractEditor({
		sourcesRoot: stageSources('monaco'),
		entryPoints: [
			'vs/editor/editor.main.ts',
			'vs/editor/editor.worker.start.ts',
			'vs/editor/common/services/editorWebWorkerMain.ts',
		],
		inlineEntryPoints: [
			apiusages,
			extrausages
		],
		typings: [],
		additionalFilesToCopyOut: [
			'vs/base/browser/dompurify/dompurify.js',
			'vs/base/browser/dompurify/dompurify.d.ts',
			'vs/base/common/marked/marked.js',
			'vs/base/common/marked/marked.d.ts',
			'vs/base/common/jsonc-parser.js',
			'vs/base/common/jsonc-parser.d.ts',
		],
		shakeLevel: 2, // 0-Files, 1-InnerFile, 2-ClassMembers
		importIgnorePattern: /\.css$/,
		transformSource: (fileName, contents) => applyMonacoConditionals(contents, fileName),
		destRoot: path.join(root, 'out-editor-src'),
		tsOutDir: '../out-monaco-editor-core/esm/vs',
	});
});

const compileEditorESMTask = task.define('compile-editor-esm', () => {

	const src = 'out-editor-src';
	const out = 'out-monaco-editor-core/esm';

	const compile = compilation.createEditorCompile(src);
	const srcPipe = readFiles(`${src}/**`, { base: `${src}` });

	return (
		compile(srcPipe)
			.pipe(i18n.processNlsFiles({
				languageDirectory: path.join(root, '..', 'vscode-loc', 'i18n'),
				fileHeader: BUNDLED_FILE_HEADER,
				languages: [...i18n.defaultLanguages, ...i18n.extraLanguages],
			}))
			.pipe(filter(['**', '!**/inlineEntryPoint*', '!**/tsconfig.json']))
			.pipe(writeFiles(out, 0o666 & ~process.umask()))
	);
});

function toExternalDTS(contents: string) {
	const lines = contents.split(/\r\n|\r|\n/);
	let killNextCloseCurlyBrace = false;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];

		if (killNextCloseCurlyBrace) {
			if ('}' === line) {
				lines[i] = '';
				killNextCloseCurlyBrace = false;
				continue;
			}

			if (line.indexOf('    ') === 0) {
				lines[i] = line.substr(4);
			} else if (line.charAt(0) === '\t') {
				lines[i] = line.substr(1);
			}

			continue;
		}

		if ('declare namespace monaco {' === line) {
			lines[i] = '';
			killNextCloseCurlyBrace = true;
			continue;
		}

		if (line.indexOf('declare namespace monaco.') === 0) {
			lines[i] = line.replace('declare namespace monaco.', 'export namespace ');
		}

		if (line.indexOf('declare var MonacoEnvironment') === 0) {
			lines[i] = `declare global {\n    var MonacoEnvironment: Environment | undefined;\n}`;
		}
	}
	return lines.join('\n').replace(/\n\n\n+/g, '\n\n');
}

const finalEditorResourcesTask = task.define('final-editor-resources', () => {
	return merge(
		// other assets
		merge(
			Readable.from(['LICENSE', 'ThirdPartyNotices.txt'].map(name => new File({
				base: root,
				path: path.join(root, name),
				contents: Buffer.from(licenseSection(`build/monaco/${name}`))
			}))),
			readFiles('src/editor/src/monaco.d.ts')
		).pipe(writeFiles('out-monaco-editor-core')),

		// place the .d.ts in the esm folder
		readFiles('src/editor/src/monaco.d.ts')
			.pipe(through(function (data: File) {
				this.push(new File({
					path: data.path.replace(/monaco\.d\.ts/, 'editor.api.d.ts'),
					base: data.base,
					contents: Buffer.from(toExternalDTS(data.contents.toString()))
				}));
			}))
			.pipe(writeFiles('out-monaco-editor-core/esm/vs/editor')),

		// package.json
		readFiles('build/monaco/package.json')
			.pipe(through(function (data: File) {
				const json = JSON.parse(data.contents.toString());
				json.private = false;

				setUnsetField(json, 'dependencies', {
					'marked': rootPackage.devDependencies.marked,
					'dompurify': rootPackage.devDependencies.dompurify,
					// Imported by Monaco-only code (see // #if MONACO in build/lib/monacoConditionals.ts).
					'@vscode/diff': rootPackage.dependencies['@vscode/diff'],
				});

				data.contents = Buffer.from(JSON.stringify(json, null, '  '));
				this.push(data);
			}))
			.pipe(writeFiles('out-monaco-editor-core')),

		// version.txt
		readFiles('build/monaco/version.txt')
			.pipe(through(function (data) {
				data.contents = Buffer.from(`monaco-editor-core: https://github.com/microsoft/vscode/tree/${sha1}`);
				this.push(data);
			}))
			.pipe(writeFiles('out-monaco-editor-core')),
	);
});

task.task('extract-editor-src',
	task.series(
		util.rimraf('out-editor-src'),
		extractEditorSrcTask
	)
);

task.task('editor-distro',
	task.series(
		task.parallel(
			util.rimraf('out-editor-src'),
			util.rimraf('out-monaco-editor-core'),
		),
		extractEditorSrcTask,
		compileEditorESMTask,
		finalEditorResourcesTask
	)
);

task.task('monacodts', task.define('monacodts', () => {
	const result = monacoapi.execute();
	fs.writeFileSync(result.filePath, result.content);
	fs.writeFileSync(standaloneEnumsPath, result.enums);
	return Promise.resolve(true);
}));

task.task('monacodts-check', task.define('monacodts-check', () => {
	const result = monacoapi.execute();
	const currentEnums = fs.readFileSync(standaloneEnumsPath).toString();
	const normalizedCurrentEnums = currentEnums.replace(/\r\n/g, '\n');
	const normalizedGeneratedEnums = result.enums.replace(/\r\n/g, '\n');
	if (!result.isTheSame || normalizedCurrentEnums !== normalizedGeneratedEnums) {
		throw new Error('Monaco declarations are no longer up to date. Run `bun run task monacodts` and commit the generated files.');
	}
	return Promise.resolve(true);
}));

export const monacoTypecheckTask = task.define('monaco-typecheck', checkMonaco);

/**
 * Sets a field on an object only if it's not already set, otherwise throws an error
 * @param obj The object to modify
 * @param field The field name to set
 * @param value The value to set
 */
function setUnsetField(obj: Record<string, unknown>, field: string, value: unknown) {
	if (obj[field] !== undefined) {
		throw new Error(`Field "${field}" is already set (but was expected to not be).`);
	}
	obj[field] = value;
}
