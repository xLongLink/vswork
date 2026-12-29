/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';

import { patchWin32Dependencies, updateExecutableIcon } from '../../../src/desktop/build/win32Resources.ts';

const root = path.resolve(import.meta.dirname, '../../..');

async function resources(file: string) {
    return NtExecutableResource.from(NtExecutable.from(await readFile(file))).entries;
}

test('desktop and server packaging stamp the intended binaries and preserve executable code', async (t) => {
    const cwd = await mkdtemp(path.join(tmpdir(), 'win32-resources-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const watcher = path.join(cwd, 'extensions/node_modules/@parcel/watcher/watcher.node');
    await mkdir(path.dirname(watcher), { recursive: true });
    const original = await readFile(path.join(root, 'test/build/packaging/fixtures/watcher.exe'));
    await writeFile(watcher, original);
    const dll = path.join(cwd, 'test_explorer_command.dll');
    await writeFile(dll, original);
    const linuxAddon = path.join(cwd, 'linux.node');
    const elf = Buffer.alloc(64);
    elf.write('\x7fELF');
    elf.writeUInt16LE(32, 60);
    elf.writeUInt16LE(31, 62);
    await writeFile(linuxAddon, elf);
    for (const folder of ['resources/app', '']) {
        const app = path.join(cwd, folder);
        await mkdir(app, { recursive: true });
        await writeFile(path.join(app, 'package.json'), '{"version":"1.23.4-dev"}');
        await writeFile(path.join(app, 'product.json'), '{"nameLong":"VSWork"}');
    }
    await patchWin32Dependencies(cwd, 'resources/app');
    assert.deepEqual(await readFile(watcher), original);
    const desktopDll = await readFile(dll);
    await patchWin32Dependencies(cwd);
    assert.deepEqual(await readFile(linuxAddon), elf);
    assert.deepEqual(await readFile(dll), desktopDll);
    for (const file of [dll, watcher]) {
        const [info] = Resource.VersionInfo.fromEntries(await resources(file));
        const values = info.getStringValues(info.getAllLanguagesForStringValues()[0]);
        assert.equal(values.OriginalFilename, path.basename(file));
        assert.equal(values.FileVersion, '1.23.4-dev');
        assert.equal(values.ProductName, 'VSWork');
        assert.equal(info.fixedInfo.fileVersionLS, 4 << 16);
        const code = (data: Buffer) =>
            NtExecutable.from(data)
                .getAllSections()
                .find((section) => section.info.name === '.text')!.data;
        assert.deepEqual(code(await readFile(file)), code(original));
    }
});

test('updater icon replacement retains the original icon group and application manifest', async (t) => {
    const cwd = await mkdtemp(path.join(tmpdir(), 'updater-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const file = path.join(cwd, 'updater.exe');
    const icon = path.join(root, 'src/desktop/resources/win32/code.ico');
    await copyFile(path.join(root, 'src/desktop/packaging/win32/inno_updater.exe'), file);
    const before = await resources(file);
    await updateExecutableIcon(file, icon);
    const after = await resources(file);
    const [group] = Resource.IconGroupEntry.fromEntries(after);
    assert.equal(group.id, Resource.IconGroupEntry.fromEntries(before)[0].id);
    assert.equal(group.icons.length, Data.IconFile.from(await readFile(icon)).icons.length);
    assert.deepEqual(after.find((entry) => entry.type === 24)?.bin, before.find((entry) => entry.type === 24)?.bin);
});
