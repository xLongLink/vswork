/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'path';

import { BuildFile as File, readFiles, removeOutput, writeFiles } from '@vswork/core/build/buildFiles.ts';
import { copyCodicons } from '@vswork/core/build/codicons.ts';
import { assembleBundle } from '@vswork/core/build/components.ts';
import { filter } from '@vswork/core/build/fileTransforms.ts';
import { getVersion } from '@vswork/core/build/getVersion.ts';
import { runtimePath } from '@vswork/core/build/layout.ts';
import { licenseSection } from '@vswork/core/build/licenses.ts';
import * as i18n from '@vswork/core/build/nls/i18n.ts';
import { nls } from '@vswork/core/build/nls/nls.ts';
import { through } from '@vswork/core/build/streams.ts';

import { buildBrowserLibraries } from '../../core/build/browserLibraries.ts';
import rootPackage from '../../package.json' with { type: 'json' };
import monacoPackage from '../packaging/package.json' with { type: 'json' };
import monacoConfig from '../tsconfig.monaco.json' with { type: 'json' };
import { compileEditor } from './compilation.ts';
import * as monacoapi from './monaco-api.ts';
import { applyMonacoConditionals } from './monacoConditionals.ts';
import * as standalone from './standalone.ts';

const root = path.resolve(import.meta.dirname, '../..');
const standaloneEnumsPath = path.join(root, 'editor/src/common/standalone/standaloneEnums.ts');
const sha1 = getVersion(root);
const semver = monacoPackage.version;
const headerVersion = semver + '(' + sha1 + ')';

const BUNDLED_FILE_HEADER = [
    '/*!-----------------------------------------------------------',
    ' * Copyright (c) Microsoft Corporation. All rights reserved.',
    ' * Version: ' + headerVersion,
    ' * Released under the MIT license',
    ' * https://github.com/xLongLink/vswork/blob/main/LICENSE',
    ' *-----------------------------------------------------------*/',
    ''
].join('\n');

async function extractEditorSrc() {
    copyCodicons();
    await buildBrowserLibraries();
    await using stage = await assembleBundle('monaco');
    const sourcesRoot = stage.path;
    const stagedPath = (file: string) => runtimePath(file.replace(/^\.\.\//, ''));
    const config = {
        ...monacoConfig,
        extends: '../../../build/config/tsconfig.base.json',
        include: monacoConfig.include.map(stagedPath),
        exclude: monacoConfig.exclude.map(stagedPath)
    };
    fs.writeFileSync(path.join(sourcesRoot, 'tsconfig.monaco.json'), JSON.stringify(config));

    const apiusages = monacoapi.execute().usageContent;
    const extrausages = fs.readFileSync(path.join(root, 'editor', 'packaging', 'monaco.usage.recipe')).toString();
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
            'vs/base/browser/css.d.ts',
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
        destRoot: path.join(root, '.build/editor-src'),
        tsOutDir: '../monaco/esm/vs'
    });
}

async function compileEditorESM() {
    const src = '.build/editor-src';
    const out = '.build/monaco/esm';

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
        filter(['**', '!**/inlineEntryPoint*'], { dot: true }),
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

async function writeEditorResources() {
    const output = path.join(root, '.build/monaco');
    const declarations = await fs.promises.readFile(path.join(root, 'editor/src/monaco.d.ts'), 'utf8');
    if ('dependencies' in monacoPackage) throw new Error('Monaco dependencies are supplied by the workspace build');
    const manifest = {
        ...monacoPackage,
        private: false,
        repository: rootPackage.repository,
        bugs: rootPackage.bugs,
        dependencies: {
            marked: rootPackage.devDependencies.marked,
            dompurify: rootPackage.devDependencies.dompurify,
            '@vscode/diff': rootPackage.dependencies['@vscode/diff']
        }
    };
    await Promise.all([
        Bun.write(path.join(output, 'LICENSE'), licenseSection('build/monaco/LICENSE')),
        Bun.write(path.join(output, 'ThirdPartyNotices.txt'), licenseSection('build/monaco/ThirdPartyNotices.txt')),
        Bun.write(path.join(output, 'monaco.d.ts'), declarations),
        Bun.write(path.join(output, 'esm/vs/editor/editor.api.d.ts'), toExternalDTS(declarations)),
        Bun.write(path.join(output, 'package.json'), JSON.stringify(manifest, null, 2)),
        Bun.write(
            path.join(output, 'version.txt'),
            `monaco-editor-core: https://github.com/xLongLink/vswork/tree/${sha1}`
        )
    ]);
}

export async function packageEditor(name: string) {
    if (name === '--list') return console.log('editor-distro\nextract-editor-src\nmonacodts\nmonacodts-check');
    if (name === 'extract-editor-src' || name === 'editor-distro') {
        await removeOutput('.build/editor-src');
        await extractEditorSrc();
        if (name === 'extract-editor-src') return;
        await removeOutput('.build/monaco');
        await compileEditorESM();
        await writeEditorResources();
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
            'Monaco declarations are no longer up to date. Run `bun run --cwd web/editor package monacodts` and commit the generated files.'
        );
    }
}

if (import.meta.main) {
    process.chdir(root);
    await packageEditor(process.argv[2] ?? 'editor-distro');
}
