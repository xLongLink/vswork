/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'path';

import { assembleBundle } from '@vswork/build/components';
import { runtimePath } from '@vswork/build/layout';

import monacoConfig from '../../../build/config/tsconfig.monaco.json' with { type: 'json' };
import { BuildFile as File, readFiles, writeFiles } from '../../../build/lib/buildFiles.ts';
import { filter } from '../../../build/lib/fileTransforms.ts';
import { getVersion } from '../../../build/lib/getVersion.ts';
import * as i18n from '../../../build/lib/i18n.ts';
import { licenseSection } from '../../../build/lib/licenses.ts';
import { nls } from '../../../build/lib/nls.ts';
import { copyCodicons } from '../../../build/lib/prepareClient.ts';
import { merge, through } from '../../../build/lib/streams.ts';
import * as util from '../../../build/lib/util.ts';
import rootPackage from '../../../package.json' with { type: 'json' };
import monacoPackage from '../packaging/package.json' with { type: 'json' };
import { compileEditor } from './compilation.ts';
import { parseObject } from './json.ts';
import * as monacoapi from './monaco-api.ts';
import { applyMonacoConditionals } from './monacoConditionals.ts';
import * as standalone from './standalone.ts';

const root = path.resolve(import.meta.dirname, '../../..');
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

async function extractEditorSrc() {
    copyCodicons();
    const sourcesRoot = await assembleBundle('monaco');
    const stagedPath = (file: string) => runtimePath(file.replace(/^\.\.\/\.\.\/src\//, ''));
    const config = {
        ...monacoConfig,
        extends: '../build/config/tsconfig.base.json',
        include: monacoConfig.include.map(stagedPath),
        exclude: monacoConfig.exclude.map(stagedPath)
    };
    fs.writeFileSync(path.join(sourcesRoot, 'tsconfig.monaco.json'), JSON.stringify(config));

    const apiusages = monacoapi.execute().usageContent;
    const extrausages = fs
        .readFileSync(path.join(root, 'src', 'editor', 'packaging', 'monaco.usage.recipe'))
        .toString();
    standalone.extractEditor({
        sourcesRoot,
        entryPoints: [
            'vs/editor/editor.main.ts',
            'vs/editor/editor.worker.start.ts',
            'vs/editor/common/services/editorWebWorkerMain.ts'
        ],
        inlineEntryPoints: [apiusages, extrausages],
        typings: [],
        additionalFilesToCopyOut: [
            'vs/base/browser/dompurify/dompurify.js',
            'vs/base/browser/dompurify/dompurify.d.ts',
            'vs/base/common/marked/marked.js',
            'vs/base/common/marked/marked.d.ts',
            'vs/base/common/jsonc-parser.js',
            'vs/base/common/jsonc-parser.d.ts'
        ],
        shakeLevel: 2, // 0-Files, 1-InnerFile, 2-ClassMembers
        importIgnorePattern: /\.css$/,
        transformSource: (fileName, contents) => applyMonacoConditionals(contents, fileName),
        destRoot: path.join(root, 'out-editor-src'),
        tsOutDir: '../out-monaco-editor-core/esm/vs'
    });
}

async function compileEditorESM() {
    const src = 'out-editor-src';
    const out = 'out-monaco-editor-core/esm';

    await pipeline(
        Readable.from(compileEditor(src)),
        nls({ preserveEnglish: true }),
        through(function (file: File) {
            if (file.sourceMap) {
                file.sourceMap.file = path.basename(file.path);
                this.push(
                    new File({
                        base: file.base,
                        path: `${file.path}.map`,
                        contents: Buffer.from(JSON.stringify(file.sourceMap))
                    })
                );
            }
            this.push(file);
        }),
        i18n.processNlsFiles({
            languageDirectory: path.join(root, '..', 'vscode-loc', 'i18n'),
            fileHeader: BUNDLED_FILE_HEADER,
            languages: [...i18n.defaultLanguages, ...i18n.extraLanguages]
        }),
        filter(['**', '!**/inlineEntryPoint*']),
        writeFiles(out, 0o666 & ~process.umask())
    );
    await pipeline(
        readFiles([`${src}/**`, '!**/*.ts', '!**/tsconfig.json', '!**/inlineEntryPoint*'], { base: src }),
        writeFiles(out, 0o666 & ~process.umask())
    );
}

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

function finalEditorResources() {
    return merge(
        // other assets
        merge(
            Readable.from(
                ['LICENSE', 'ThirdPartyNotices.txt'].map(
                    (name) =>
                        new File({
                            base: root,
                            path: path.join(root, name),
                            contents: Buffer.from(licenseSection(`build/monaco/${name}`))
                        })
                )
            ),
            readFiles('src/editor/src/monaco.d.ts')
        ).pipe(writeFiles('out-monaco-editor-core')),

        // place the .d.ts in the esm folder
        readFiles('src/editor/src/monaco.d.ts')
            .pipe(
                through(function (data: File) {
                    this.push(
                        new File({
                            path: data.path.replace(/monaco\.d\.ts/, 'editor.api.d.ts'),
                            base: data.base,
                            contents: Buffer.from(toExternalDTS(data.contents.toString()))
                        })
                    );
                })
            )
            .pipe(writeFiles('out-monaco-editor-core/esm/vs/editor')),

        // package.json
        readFiles('src/editor/packaging/package.json')
            .pipe(
                through(function (data: File) {
                    const json = parseObject(data.contents.toString());
                    json.private = false;

                    setUnsetField(json, 'dependencies', {
                        marked: rootPackage.devDependencies.marked,
                        dompurify: rootPackage.devDependencies.dompurify,
                        // Imported by Monaco-only code (see monacoConditionals.ts).
                        '@vscode/diff': rootPackage.dependencies['@vscode/diff']
                    });

                    data.contents = Buffer.from(JSON.stringify(json, null, '  '));
                    this.push(data);
                })
            )
            .pipe(writeFiles('out-monaco-editor-core')),

        // version.txt
        readFiles('src/editor/packaging/version.txt')
            .pipe(
                through(function (data) {
                    data.contents = Buffer.from(`monaco-editor-core: https://github.com/microsoft/vscode/tree/${sha1}`);
                    this.push(data);
                })
            )
            .pipe(writeFiles('out-monaco-editor-core'))
    );
}

export async function packageEditor(name: string) {
    if (name === '--list') return console.log('editor-distro\nextract-editor-src\nmonacodts\nmonacodts-check');
    if (name === 'extract-editor-src' || name === 'editor-distro') {
        await util.rimraf('out-editor-src');
        await extractEditorSrc();
        if (name === 'extract-editor-src') return;
        await util.rimraf('out-monaco-editor-core');
        await compileEditorESM();
        await util.streamToPromise(finalEditorResources());
        return;
    }
    if (name !== 'monacodts' && name !== 'monacodts-check') throw new Error(`Unknown editor target: ${name}`);
    const result = monacoapi.execute();
    if (name === 'monacodts') {
        fs.writeFileSync(result.filePath, result.content);
        fs.writeFileSync(standaloneEnumsPath, result.enums);
        return;
    }
    const currentEnums = fs.readFileSync(standaloneEnumsPath).toString();
    const normalizedCurrentEnums = currentEnums.replace(/\r\n/g, '\n');
    const normalizedGeneratedEnums = result.enums.replace(/\r\n/g, '\n');
    if (!result.isTheSame || normalizedCurrentEnums !== normalizedGeneratedEnums) {
        throw new Error(
            'Monaco declarations are no longer up to date. Run `bun run --cwd src/editor package monacodts` and commit the generated files.'
        );
    }
}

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
