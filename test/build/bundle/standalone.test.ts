/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as crypto from 'crypto';
import * as fs from 'fs';
import { suite, test, type TestContext } from 'node:test';
import * as os from 'os';
import * as path from 'path';
import { Writable } from 'stream';
import { pipeline } from 'stream/promises';
import * as vm from 'vm';

import { SourceMapConsumer } from 'source-map';

import { type BuildFile, readFiles, writeFiles } from '../../../src/core/build/buildFiles.ts';
import { filter } from '../../../src/core/build/fileTransforms.ts';
import { transpileFiles } from '../../../src/core/build/transpile.ts';
import { createNLSCollector, nlsPlugin } from '../../../src/workbench/build/nls-plugin.ts';
import {
    compileEarlyBootstraps,
    compileLocalizedScripts,
    compileStandaloneFiles
} from '../../../src/workbench/build/standalone.ts';
import { parseSourceMap, stageSources } from './fixture.ts';

const srcDir = stageSources('standalone-test');
const sourceMapRoot = 'https://example.test/sourcemaps/commit';
const sourceMapBaseUrl = `${sourceMapRoot}/core`;
const preloads = [
    {
        file: 'vs/base/parts/sandbox/electron-browser/preload.ts',
        markers: ['startsWith(', 'postMessage(', 'exposeInMainWorld(']
    },
    {
        file: 'vs/base/parts/sandbox/electron-browser/preload-aux.ts',
        markers: ['startsWith(', 'setZoomLevel(', 'exposeInMainWorld(']
    },
    {
        file: 'vs/platform/browserView/electron-browser/preload-browserView.ts',
        markers: ['isTrusted', 'exposeInMainWorld(', 'getBoundingClientRect(', '_onPicked(']
    }
];
const javascriptFiles = preloads.map(({ file }) => file.replace(/\.ts$/, '.js')).sort();

test('early bootstraps load external entry points after initializing the cache and product metadata', async (t) => {
    const root = await temporaryDirectory(t);
    const out = path.join(root, 'out');
    await compileEarlyBootstraps(
        [path.join(srcDir, 'main.ts'), path.join(srcDir, 'bootstrap-fork.ts')],
        out,
        true,
        true,
        sourceMapBaseUrl
    );
    await Bun.write(path.join(root, 'package.json'), JSON.stringify({ type: 'module', version: '1.2.3' }));
    await Bun.write(path.join(root, 'product.json'), JSON.stringify({ nameShort: 'Fixture' }));
    await Bun.write(path.join(out, 'mainImpl.js'), 'console.log(process._vscodeNodeCompileCacheStatus.kind)');
    await Bun.write(
        path.join(out, 'child.js'),
        'console.log(globalThis._VSCODE_PRODUCT_JSON.nameShort, globalThis._VSCODE_PACKAGE_JSON.version)'
    );
    const env = { ...process.env, VSCODE_DEV: '1', VSCODE_ESM_ENTRYPOINT: 'child', VSCODE_PARENT_PID: undefined };
    const run = (file: string) => Bun.$`${process.execPath} ${file}`.cwd(out).env(env).text();
    assert.strictEqual((await run('main.js')).trim(), 'main');
    assert.strictEqual((await run('bootstrap-fork.js')).trim(), 'Fixture 1.2.3');
});

test('localized workers map placeholders back to the original TypeScript from nested output paths', async (t) => {
    const root = await temporaryDirectory(t);
    const out = path.join(root, 'out');
    const entry = path.join(root, 'nested/worker.ts');
    const source = `import { localize } from '../nls.js';\nconsole.log(localize('key', 'Message'));`;
    await Bun.write(entry, source);
    await Bun.write(
        path.join(root, 'nls.ts'),
        'export function localize(key: string, message: string) { return key + message; }'
    );
    const plugin = nlsPlugin({ baseDir: root, collector: createNLSCollector() });
    const files = await compileLocalizedScripts(out, true, {
        root,
        entrypoints: [entry],
        target: 'browser',
        minify: true,
        plugins: [plugin]
    });
    const js = files.find((file) => file.path.endsWith('.js'))!.text;
    const map = new SourceMapConsumer(parseSourceMap(files.find((file) => file.path.endsWith('.map'))!.text));
    const before = js.slice(0, js.indexOf('%%NLS:nested/worker#key%%')).split('\n');
    assert.ok(js.includes('%%NLS:nested/worker#key%%'));
    const position = map.originalPositionFor({ line: before.length, column: before.at(-1)!.length });
    assert.strictEqual(path.resolve(out, 'nested', position.source), entry);
    assert.strictEqual(position.line, 2);
    assert.strictEqual(map.sourceContentFor(position.source), source);
});

suite('standalone preloads', () => {
    for (const minify of [false, true]) {
        for (const { mode, baseUrl } of [
            { mode: 'local', baseUrl: undefined },
            { mode: 'empty CDN base', baseUrl: '' },
            { mode: 'CDN', baseUrl: sourceMapBaseUrl },
            { mode: 'CDN with trailing slash', baseUrl: `${sourceMapBaseUrl}/` }
        ]) {
            test(`links original sources for all preloads (minify: ${minify}, ${mode})`, async (t) => {
                const root = await temporaryDirectory(t);
                const outDir = path.join(root, 'out');
                await compileStandaloneFiles(srcDir, outDir, 'desktop', minify, baseUrl);
                const localDir = path.join(root, 'local');
                if (baseUrl !== undefined) {
                    await compileStandaloneFiles(srcDir, localDir, 'desktop', minify);
                }

                assert.deepStrictEqual(
                    await outputFiles(outDir),
                    javascriptFiles.flatMap((file) => [file, `${file}.map`]).sort()
                );
                const results = await Promise.all(
                    preloads.map(async ({ file, markers }) => {
                        const entryPath = path.join(srcDir, file);
                        const outPath = path.join(outDir, file.replace(/\.ts$/, '.js'));
                        const [source, output, mapText] = await Promise.all([
                            fs.promises.readFile(entryPath, 'utf8'),
                            fs.promises.readFile(outPath, 'utf8'),
                            fs.promises.readFile(`${outPath}.map`, 'utf8')
                        ]);
                        if (baseUrl !== undefined) {
                            const localPath = path.join(localDir, path.relative(outDir, outPath));
                            const local = await fs.promises.readFile(localPath, 'utf8');
                            assert.strictEqual(
                                output.replace(/^\/\/# sourceMappingURL=.+$/m, ''),
                                local.replace(/^\/\/# sourceMappingURL=.+$/m, '')
                            );
                            assert.strictEqual(mapText, await fs.promises.readFile(`${localPath}.map`, 'utf8'));
                        }
                        const map = parseSourceMap(mapText);
                        const consumer = new SourceMapConsumer(map);
                        const sourcePath = path.relative(path.dirname(outPath), entryPath).replaceAll('\\', '/');
                        const expectedURL = baseUrl
                            ? `${sourceMapBaseUrl}/${file.replace(/\.ts$/, '.js.map')}`
                            : `${path.basename(outPath)}.map`;
                        const expectedComment = `//# sourceMappingURL=${expectedURL}`;
                        new vm.Script(output, { filename: outPath });

                        return {
                            actual: {
                                file,
                                comments: output.match(/^\/\/# sourceMappingURL=.+$/gm),
                                sources: map.sources,
                                embedsOriginalSource:
                                    map.sourcesContent?.length === 1 && map.sourcesContent[0] === source,
                                header: consumer.originalPositionFor({ line: 1, column: 0 }),
                                positions: markers.map((marker) => {
                                    const { source, line, column } = consumer.originalPositionFor(
                                        positionOf(output, marker)
                                    );
                                    return { marker, source, line, column };
                                })
                            },
                            expected: {
                                file,
                                comments: [expectedComment],
                                sources: [sourcePath],
                                embedsOriginalSource: true,
                                header: { source: null, line: null, column: null, name: null },
                                positions: markers.map((marker) => ({
                                    marker,
                                    source: sourcePath,
                                    ...positionOf(source, marker)
                                }))
                            }
                        };
                    })
                );

                assert.deepStrictEqual(
                    results.map((result) => result.actual),
                    results.map((result) => result.expected)
                );
            });
        }
    }

    for (const target of ['server', 'server-web', 'web'] as const) {
        test(`does not read or emit desktop preloads for ${target}`, async (t) => {
            const root = await temporaryDirectory(t);
            const outDir = path.join(root, 'out');
            await compileStandaloneFiles(path.join(root, 'missing-src'), outDir, target, true, sourceMapBaseUrl);
            assert.strictEqual(fs.existsSync(outDir), false);
        });
    }

    test('development transpilation keeps inline maps without embedded sources', async (t) => {
        const outDir = path.join(await temporaryDirectory(t), 'out');
        await transpileFiles(
            srcDir,
            outDir,
            preloads.map(({ file }) => path.join(srcDir, file))
        );
        const maps = await Promise.all(
            preloads.map(async ({ file }) => {
                const outPath = path.join(outDir, file.replace(/\.ts$/, '.js'));
                const output = await fs.promises.readFile(outPath, 'utf8');
                const encodedMap = output.match(/^\/\/# sourceMappingURL=data:application\/json;base64,(?<map>.+)$/m)
                    ?.groups?.map;
                assert.ok(encodedMap);
                const map = parseSourceMap(Buffer.from(encodedMap, 'base64').toString('utf8'));
                return {
                    sources: map.sources.map((source) => path.normalize(source)),
                    sourcesContent: map.sourcesContent
                };
            })
        );
        assert.deepStrictEqual(
            { files: await outputFiles(outDir), maps },
            {
                files: javascriptFiles,
                maps: preloads.map(({ file }) => ({ sources: [path.join(srcDir, file)], sourcesContent: undefined }))
            }
        );
    });

    test('CI upload layout and map stripping retain final JavaScript and checksum bytes', async (t) => {
        const root = await temporaryDirectory(t);
        const outDir = path.join(root, 'out');
        const packagedOut = path.join(root, 'package', 'out');
        await compileStandaloneFiles(srcDir, outDir, 'desktop', true, sourceMapBaseUrl);
        const finalContents = await Promise.all(
            javascriptFiles.map((file) => fs.promises.readFile(path.join(outDir, file)))
        );
        const uploadedPaths: string[] = [];

        // Match upload-sourcemaps.ts: select maps relative to the output root and insert core/.
        await pipeline(
            readFiles('**/*.map', { cwd: outDir, base: outDir }),
            new Writable({
                objectMode: true,
                write(file: BuildFile, _encoding, callback) {
                    file.path = path.join(file.base, 'core', file.relative);
                    uploadedPaths.push(file.relative.replaceAll('\\', '/'));
                    callback();
                }
            })
        );

        // Match the desktop CI filter without assembling an Electron distribution.
        await pipeline(
            readFiles('**', { cwd: outDir, base: outDir }),
            filter(['**', '!**/*.{js,css}.map'], { dot: true }),
            writeFiles(packagedOut)
        );

        const packagedContents = await Promise.all(
            javascriptFiles.map((file) => fs.promises.readFile(path.join(packagedOut, file)))
        );
        assert.deepStrictEqual(
            {
                uploadedPaths: uploadedPaths.sort(),
                packagedFiles: await outputFiles(packagedOut),
                comments: packagedContents.map((contents) => contents.toString().trimEnd().split('\n').at(-1)),
                checksums: packagedContents.map(checksum),
                unchangedBytes: packagedContents.map((contents, index) => contents.equals(finalContents[index]))
            },
            {
                uploadedPaths: javascriptFiles.map((file) => `core/${file}.map`),
                packagedFiles: javascriptFiles,
                comments: javascriptFiles.map((file) => `//# sourceMappingURL=${sourceMapRoot}/core/${file}.map`),
                checksums: finalContents.map(checksum),
                unchangedBytes: javascriptFiles.map(() => true)
            }
        );

        const preloadIndex = javascriptFiles.indexOf('vs/base/parts/sandbox/electron-browser/preload.js');
        const beforeURLRewrite = finalContents[preloadIndex]
            .toString()
            .replace(/^\/\/# sourceMappingURL=.+$/m, '//# sourceMappingURL=preload.js.map');
        assert.notStrictEqual(checksum(finalContents[preloadIndex]), checksum(Buffer.from(beforeURLRewrite)));
    });

    test('fails rather than skipping missing standalone sources', async (t) => {
        const root = await temporaryDirectory(t);
        await assert.rejects(
            compileStandaloneFiles(path.join(root, 'missing-src'), path.join(root, 'out'), 'desktop', true),
            /missing-src/
        );
    });
});

async function temporaryDirectory(t: TestContext): Promise<string> {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vscode-standalone-test-'));
    t.after(() => fs.promises.rm(root, { recursive: true, force: true }));
    return root;
}

async function outputFiles(outDir: string): Promise<string[]> {
    const entries = await fs.promises.readdir(outDir, { recursive: true, withFileTypes: true });
    return entries
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(outDir, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
        .sort();
}

function positionOf(source: string, token: string): { line: number; column: number } {
    const offset = source.indexOf(token);
    assert.ok(offset >= 0, `Missing token: ${token}`);
    const prefix = source.slice(0, offset);
    return { line: prefix.split('\n').length, column: offset - prefix.lastIndexOf('\n') - 1 };
}

function checksum(contents: Buffer): string {
    return crypto.createHash('sha256').update(contents).digest('base64').replace(/=+$/, '');
}
