/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { spawn } from 'child_process';
import { once } from 'events';
import * as fs from 'fs/promises';
import { createRequire, type SourceMapPayload } from 'module';
import { suite, test } from 'node:test';
import * as os from 'os';
import * as path from 'path';
import { setTimeout as delay } from 'timers/promises';
import { pathToFileURL } from 'url';

import { buildExtension } from '../../../src/extensions/build/compile.mts';

suite('extension transpilation pipeline', () => {
    test('watcher recompiles source edits and recovers from compiler errors', async () => {
        const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-extension-watch-'));
        try {
            const extension = path.join(root, 'src/extensions', 'watch-fixture');
            const source = path.join(extension, 'src', 'entry.ts');
            const output = path.join(extension, 'out', 'entry.js');
            await fs.mkdir(path.dirname(source), { recursive: true });
            await fs.writeFile(path.join(extension, 'package.json'), '{"type":"commonjs"}');
            await fs.writeFile(
                path.join(extension, 'tsconfig.json'),
                JSON.stringify({
                    compilerOptions: {
                        module: 'commonjs',
                        target: 'es2024',
                        rootDir: './src',
                        outDir: './out',
                        types: []
                    },
                    include: ['src/**/*']
                })
            );
            await fs.writeFile(source, 'export const value: number = 1;');

            const child = spawn(
                process.execPath,
                [
                    '--input-type=module',
                    '-e',
                    `
				process.once('message', () => process.exit(0));
				const { buildExtension } = await import(${JSON.stringify(new URL('../../../src/extensions/build/compile.mts', import.meta.url).href)});
				await buildExtension(${JSON.stringify(path.join(extension, 'tsconfig.json'))}, "watch");
			`
                ],
                { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] }
            );
            const exited = once(child, 'exit');
            let stdout = '';
            let stderr = '';
            child.stdout!.on('data', (data) => {
                stdout += data;
            });
            child.stderr!.on('data', (data) => {
                stderr += data;
            });

            async function waitForCompilation(count: number) {
                const deadline = Date.now() + 30_000;
                while (stdout.split('Finished compilation').length - 1 < count) {
                    assert.strictEqual(child.exitCode, null, stdout + stderr);
                    assert.ok(Date.now() < deadline, `Timed out waiting for compilation ${count}:\n${stdout}${stderr}`);
                    await delay(50);
                }
            }

            try {
                await waitForCompilation(1);
                assert.match(await fs.readFile(output, 'utf8'), /value = 1/);
                await fs.writeFile(source, 'export const value: number = 2;');
                await waitForCompilation(2);
                assert.match(await fs.readFile(output, 'utf8'), /value = 2/);

                await fs.writeFile(source, 'export const value: number = "invalid";');
                await waitForCompilation(3);
                assert.match(stdout, /error TS2322:/);

                await fs.writeFile(source, 'export const value: number = 3;');
                await waitForCompilation(4);
                assert.match(await fs.readFile(output, 'utf8'), /value = 3/);

                const resource = path.join(extension, 'src', '.resource.json');
                const copy = path.join(extension, 'out', '.resource.json');
                await fs.writeFile(resource, '{"updated":true}');
                await waitForCompilation(5);
                assert.equal(await fs.readFile(copy, 'utf8'), '{"updated":true}');
                await fs.unlink(resource);
                await waitForCompilation(6);
                await assert.rejects(fs.access(copy), { code: 'ENOENT' });
            } finally {
                if (child.connected) {
                    child.send('stop');
                }
                await exited;
            }
        } finally {
            await fs.rm(root, { recursive: true, force: true });
        }
    });

    for (const [kind, specifier] of [
        ['literal', `/* lazy */ './feature'`],
        ['computed', 'name'],
        ['template', '`./${name.slice(2)}`']
    ]) {
        test(`classic CommonJS resolves ${kind} extensionless imports lazily`, async (t) => {
            const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-extension-import-'));
            t.after(() => fs.rm(root, { recursive: true, force: true }));
            const extension = path.join(root, 'src/extensions/lazy');
            await fs.mkdir(path.join(extension, 'src'), { recursive: true });
            await fs.writeFile(
                path.join(extension, 'tsconfig.json'),
                JSON.stringify({
                    compilerOptions: { module: 'commonjs', target: 'es2024', rootDir: './src' },
                    include: ['src/**/*']
                })
            );
            await fs.writeFile(
                path.join(extension, 'src/entry.ts'),
                `export const load = (name: string) => import(${specifier});`
            );
            await fs.writeFile(path.join(extension, 'src/feature.ts'), 'export const value: number = 42;');
            await buildExtension(path.join(extension, 'tsconfig.json'), 'transpile');
            const code = await fs.readFile(path.join(extension, 'out/entry.js'), 'utf8');
            assert.doesNotMatch(code, /\bimport\s*\(/);
            const require = createRequire(path.join(extension, 'package.json'));
            const { load } = require('./out/entry.js') as { load: (name: string) => Promise<{ value: number }> };
            assert.equal(require.cache[require.resolve('./out/feature.js')], undefined);
            assert.equal((await load('./feature')).value, 42);
            assert.ok(require.cache[require.resolve('./out/feature.js')]);
        });
    }

    test('emits loadable modules for ts, mts and cts without copying sources or declarations', async () => {
        const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-extension-pipeline-'));
        try {
            const extension = path.join(root, 'src/extensions', 'pipeline-fixture');
            const source = path.join(extension, 'src');
            const out = path.join(extension, 'out');
            await fs.mkdir(source, { recursive: true });
            await fs.writeFile(path.join(extension, 'package.json'), '{"type":"commonjs"}');
            await fs.writeFile(
                path.join(extension, 'tsconfig.json'),
                JSON.stringify({
                    compilerOptions: { module: 'nodenext', target: 'es2024', rootDir: './src', outDir: './out' },
                    include: ['src/**/*']
                })
            );
            for (const suffix of ['ts', 'mts', 'cts']) {
                await fs.writeFile(path.join(source, `entry.${suffix}`), 'export const value: number = 42;');
                await fs.writeFile(path.join(source, `types.d.${suffix}`), 'export interface Value { value: number; }');
            }
            await fs.writeFile(path.join(source, '.resource.json'), '{"resource":true}');
            const project = path.join(extension, 'tsconfig.json');
            await buildExtension(project, 'transpile');
            const require = createRequire(path.join(extension, 'package.json'));
            type Entry = { value: number };
            const esm = (await import(pathToFileURL(path.join(out, 'entry.mjs')).href)) as Entry;
            const code = await fs.readFile(path.join(out, 'entry.mjs'), 'utf8');
            const map = JSON.parse(Buffer.from(code.split('base64,').at(-1)!, 'base64').toString()) as SourceMapPayload;
            assert.equal(path.resolve(out, map.sources[0]), path.join(source, 'entry.mts'));
            assert.deepStrictEqual(map.sourcesContent, ['export const value: number = 42;']);
            assert.deepStrictEqual(
                {
                    files: (await fs.readdir(out)).sort(),
                    values: [
                        (require(path.join(out, 'entry.js')) as Entry).value,
                        esm.value,
                        (require(path.join(out, 'entry.cjs')) as Entry).value
                    ],
                    resource: await fs.readFile(path.join(out, '.resource.json'), 'utf8')
                },
                {
                    files: ['.resource.json', 'entry.cjs', 'entry.js', 'entry.mjs'],
                    values: [42, 42, 42],
                    resource: '{"resource":true}'
                }
            );

            await fs.writeFile(path.join(source, 'entry.ts'), 'export const value = ;');
            await assert.rejects(buildExtension(project, 'transpile'), /entry\.ts/);
        } finally {
            await fs.rm(root, { recursive: true, force: true });
        }
    });
});
