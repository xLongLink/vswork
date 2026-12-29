/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import fs from 'fs';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { suite, test } from 'node:test';
import os from 'os';
import path from 'path';

import { ZipFile } from 'yazl';

import { ensureBuiltInExtension } from '../../../src/extensions/build/builtInExtensions.mts';
import {
    copySharedDependency,
    createVscodeignoreFilter,
    isPackagedTypeScriptFile
} from '../../../src/extensions/build/extensions.mts';

test('a verified VSIX replaces the cached extension only after its manifest is validated', async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vswork-vsix-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const vsix = path.join(root, 'test.vsix');
    const zip = new ZipFile();
    zip.addBuffer(Buffer.from('{"version":"2.0.0"}'), 'extension/package.json');
    zip.addBuffer(Buffer.from('entry'), 'extension/dist/main.js');
    zip.addBuffer(Buffer.from('outside'), 'other.txt');
    zip.end();
    await pipeline(zip.outputStream, fs.createWriteStream(vsix));

    const metadata = {
        id: 'test',
        publisherDisplayName: 'publisher',
        publisherId: { publisherId: 'id', publisherName: 'publisher', displayName: 'publisher', flags: '' }
    };
    const extension = {
        name: 'publisher.test',
        repo: '',
        version: '2.0.0',
        vsix,
        metadata,
        sha256: createHash('sha256').update(fs.readFileSync(vsix)).digest('hex')
    };
    const destination = path.join(root, extension.name);
    const manifest = path.join(destination, 'package.json');
    const readManifest = () =>
        JSON.parse(fs.readFileSync(manifest, 'utf8')) as { version: string; __metadata?: typeof metadata };
    fs.mkdirSync(destination);
    fs.writeFileSync(manifest, '{"version":"1.0.0"}');
    await assert.rejects(ensureBuiltInExtension({ ...extension, sha256: '0'.repeat(64) }, root), /Checksum mismatch/);
    await assert.rejects(ensureBuiltInExtension({ ...extension, version: '3.0.0' }, root), /Unexpected version/);
    assert.equal(readManifest().version, '1.0.0');

    const linked = new ZipFile();
    linked.addBuffer(Buffer.from('package.json'), 'extension/link', { mode: 0o120777 });
    linked.end();
    const linkedVsix = path.join(root, 'linked.vsix');
    await pipeline(linked.outputStream, fs.createWriteStream(linkedVsix));
    const sha256 = createHash('sha256').update(fs.readFileSync(linkedVsix)).digest('hex');
    await assert.rejects(
        ensureBuiltInExtension({ ...extension, vsix: linkedVsix, sha256 }, root),
        /Unexpected symlink/
    );
    assert.equal(readManifest().version, '1.0.0');
    fs.unlinkSync(linkedVsix);

    await ensureBuiltInExtension(extension, root);
    assert.equal(fs.readFileSync(path.join(destination, 'dist/main.js'), 'utf8'), 'entry');
    assert.equal(readManifest().__metadata?.id, metadata.id);
    assert.ok(!fs.existsSync(path.join(destination, 'other.txt')));
    fs.unlinkSync(vsix);
    assert.equal(await ensureBuiltInExtension(extension, root), destination);
    assert.deepStrictEqual(fs.readdirSync(root), [extension.name]);
});

suite('isPackagedTypeScriptFile', () => {
    test('keeps package.json and lib, without the compiler, typescriptServices and most declarations', () => {
        const files = [
            '',
            'package.json',
            'README.md',
            'bin/tsc',
            'lib',
            'lib/typescript.js',
            'lib/tsserver.js',
            'lib/_tsserver.js',
            'lib/typesMap.json',
            'lib/tsc.js',
            'lib/_tsc.js',
            'lib/tsc6.js',
            'lib/typescriptServices.js',
            'lib/lib.d.ts',
            'lib/lib.es2015.d.ts',
            'lib/typescript.d.ts',
            'lib/protocol.d.ts',
            'lib/tsserverlibrary.d.ts',
            'lib/cs',
            'lib/cs/diagnosticMessages.generated.json'
        ];

        assert.deepStrictEqual(files.filter(isPackagedTypeScriptFile), [
            '',
            'package.json',
            'lib',
            'lib/typescript.js',
            'lib/tsserver.js',
            'lib/_tsserver.js',
            'lib/typesMap.json',
            'lib/lib.d.ts',
            'lib/lib.es2015.d.ts',
            'lib/typescript.d.ts',
            'lib/protocol.d.ts',
            'lib/cs',
            'lib/cs/diagnosticMessages.generated.json'
        ]);
    });
});

suite('copySharedDependency', () => {
    test("places the files of a package in Bun's virtual store at their destination, for the module filters", (t) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-extensions-'));
        t.after(() => fs.rmSync(root, { recursive: true, force: true }));
        const folder = path.join(root, 'node_modules', '.bun', 'x@1.0.0', 'node_modules', 'x');
        for (const file of ['index.js', 'README.md', 'test/index.js']) {
            fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
            fs.writeFileSync(path.join(folder, file), file);
        }
        copySharedDependency(folder, 'extensions/node_modules/x', root);
        const packaged = path.join(root, 'extensions/node_modules/x');
        assert.deepStrictEqual(fs.readdirSync(packaged), ['index.js']);
        assert.strictEqual(fs.readFileSync(path.join(packaged, 'index.js'), 'utf8'), 'index.js');
    });
});

suite('createVscodeignoreFilter', () => {
    function createFilter(t: { after(fn: () => void): void }, vscodeignore: string): (filePath: string) => boolean {
        const extensionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-extensions-'));
        t.after(() => fs.rmSync(extensionPath, { recursive: true, force: true }));
        fs.writeFileSync(path.join(extensionPath, '.vscodeignore'), vscodeignore);
        return createVscodeignoreFilter(extensionPath);
    }

    test('selects only the negated files of a dependency when everything else is ignored', (t) => {
        const isPackaged = createFilter(
            t,
            [
                '**',
                'node_modules/@github/copilot/index.js',
                'node_modules/@github/copilot/prebuilds/**',
                '# Comments are skipped',
                '!node_modules/@github/copilot/package.json',
                '!node_modules/@github/copilot/sdk/*.js',
                '!node_modules/@github/copilot/sdk/prebuilds/*/*.node',
                '!node_modules/@github/copilot/sdk/prebuilds/*/spawn-helper',
                '!node_modules/@github/copilot/sdk/tgrep/bin/*/**'
            ].join('\n')
        );
        const files = [
            'node_modules/@github/copilot/package.json',
            'node_modules/@github/copilot/README.md',
            'node_modules/@github/copilot/index.js',
            'node_modules/@github/copilot/prebuilds/darwin-arm64/pty.node',
            'node_modules/@github/copilot/sharp/index.js',
            'node_modules/@github/copilot/sdk/index.js',
            'node_modules/@github/copilot/sdk/index.d.ts',
            'node_modules/@github/copilot/sdk/worker/worker.js',
            'node_modules/@github/copilot/sdk/prebuilds/darwin-arm64/runtime.node',
            'node_modules/@github/copilot/sdk/prebuilds/darwin-arm64/spawn-helper',
            'node_modules/@github/copilot/sdk/prebuilds/darwin-arm64/runtime.pdb',
            'node_modules/@github/copilot/sdk/tgrep/bin/linux-x64/tgrep'
        ];

        assert.deepStrictEqual(files.filter(isPackaged), [
            'node_modules/@github/copilot/package.json',
            'node_modules/@github/copilot/sdk/index.js',
            'node_modules/@github/copilot/sdk/prebuilds/darwin-arm64/runtime.node',
            'node_modules/@github/copilot/sdk/prebuilds/darwin-arm64/spawn-helper',
            'node_modules/@github/copilot/sdk/tgrep/bin/linux-x64/tgrep'
        ]);
    });

    test('matches like vsce: folder names relative to the extension, negated patterns over ignored ones, CRLF line endings', (t) => {
        const isPackaged = createFilter(t, 'src\r\nbuild/\r\n*.map\r\n!assets/\r\nassets/large.png\r\n');
        const files = [
            'src/extension.ts',
            'build/Release/native.node',
            'extension.js.map',
            'dist/extension.js',
            'assets/large.png',
            'assets/icon.png',
            'node_modules/dependency/src/index.js',
            'node_modules/dependency/build/Release/native.node'
        ];

        assert.deepStrictEqual(files.filter(isPackaged), [
            'dist/extension.js',
            'assets/large.png',
            'assets/icon.png',
            'node_modules/dependency/src/index.js',
            'node_modules/dependency/build/Release/native.node'
        ]);
    });
});
