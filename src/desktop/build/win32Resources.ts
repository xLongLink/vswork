/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { glob, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';

async function editResources(file: string, edit: (resources: NtExecutableResource) => void): Promise<void> {
    const data = await readFile(file);
    // Dependencies can ship ELF and Mach-O prebuilds alongside Windows addons.
    if (file.endsWith('.node') && data.toString('latin1', 0, 2) !== 'MZ') {
        return;
    }
    // Resource edits invalidate the original signature. Generate unsigned files before any signing stage.
    const executable = NtExecutable.from(data, { ignoreCert: true });
    const resources = NtExecutableResource.from(executable);
    edit(resources);
    resources.outputResource(executable);
    await writeFile(file, Buffer.from(executable.generate()));
}

export async function updateExecutableIcon(file: string, iconPath: string): Promise<void> {
    const icons = Data.IconFile.from(await readFile(iconPath)).icons.map((icon) => icon.data);
    await editResources(file, ({ entries }) => {
        const [group] = Resource.IconGroupEntry.fromEntries(entries);
        Resource.IconGroupEntry.replaceIconsForResource(entries, group?.id ?? 1, group?.lang ?? 1033, icons);
    });
}

export async function patchWindowsRuntime(runtime: string, version: string, name: string, folder: string) {
    const sdk = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Windows Kits/10/bin');
    const tools = await Array.fromAsync(glob('*/{x64,x86}/signtool.exe', { cwd: sdk }));
    const tool = tools.sort((a, b) => {
        const version = (file: string) => file.split(path.sep)[0];
        return version(b).localeCompare(version(a), 'en', { numeric: true }) || a.localeCompare(b);
    })[0];
    if (!tool) {
        throw new Error(`Missing Windows SDK signing tool in ${sdk}`);
    }
    for await (const relative of glob('**/*.{exe,dll}', { cwd: runtime })) {
        const check = spawnSync(path.join(sdk, tool), ['verify', '/pa', '/all', '/v', path.join(runtime, relative)], {
            encoding: 'utf8'
        });
        if (check.error) {
            throw check.error;
        }
        const output = check.stdout + check.stderr;
        if (check.status !== 0 && !/Signature Index:\s*\d+/i.test(output)) {
            if (/no signature found/i.test(output)) {
                continue;
            }
            throw new Error(`Cannot inspect signature of ${relative}: ${output}`);
        }
        const result = spawnSync(path.join(sdk, tool), ['remove', '/s', path.join(runtime, relative)], {
            encoding: 'utf8'
        });
        if (result.error) {
            throw result.error;
        }
        if (result.status !== 0 && !/no signatures? found/i.test(result.stdout + result.stderr)) {
            throw new Error(`Cannot remove signature from ${relative}: ${result.stderr || result.stdout}`);
        }
    }
    const file = path.join(runtime, 'electron.exe');
    await updateExecutableIcon(file, 'src/desktop/resources/win32/code.ico');
    await editResources(file, (resources) => {
        for (const info of Resource.VersionInfo.fromEntries(resources.entries)) {
            for (const translation of info.getAllLanguagesForStringValues()) {
                info.setFileVersion(version.split('-')[0], translation.lang);
                info.setProductVersion(version.split('-')[0], translation.lang);
                info.setStringValues(translation, {
                    CompanyName: 'Microsoft Corporation',
                    FileDescription: name,
                    LegalCopyright: 'Copyright (C) 2026 Microsoft. All rights reserved',
                    ProductName: name,
                    ProductVersion: version
                });
            }
            info.outputToResourceEntries(resources.entries);
        }
        if (folder) {
            const table = Resource.StringTable.fromEntries(1033, resources.entries);
            table.setById(2, folder);
            table.replaceStringEntriesForExecutable(resources);
        }
    });
}

export async function patchWin32Dependencies(cwd: string, desktopAppFolder?: string): Promise<void> {
    const app = path.join(cwd, desktopAppFolder ?? '');
    const manifest: unknown = JSON.parse(await readFile(path.join(app, 'package.json'), 'utf8'));
    const product: unknown = JSON.parse(await readFile(path.join(app, 'product.json'), 'utf8'));
    if (!manifest || typeof manifest !== 'object' || !('version' in manifest) || typeof manifest.version !== 'string') {
        throw new Error(`Invalid version in ${path.join(app, 'package.json')}`);
    }
    if (!product || typeof product !== 'object' || !('nameLong' in product) || typeof product.nameLong !== 'string') {
        throw new Error(`Invalid nameLong in ${path.join(app, 'product.json')}`);
    }
    const { version } = manifest;
    const { nameLong } = product;
    const patterns = ['**/*.node', '**/rg.exe', '**/tgrep.exe', '**/MicrosoftAuthClientCore.dll'];
    if (desktopAppFolder) {
        patterns.push('**/*explorer_command*.dll');
    }
    const exclude = desktopAppFolder ? ['extensions/node_modules/@parcel/watcher/**'] : [];
    for await (const dependency of glob(patterns, { cwd, exclude })) {
        const basename = path.basename(dependency);
        await editResources(path.join(cwd, dependency), ({ entries }) => {
            const versions = Resource.VersionInfo.fromEntries(entries);
            if (!versions.length) {
                versions.push(Resource.VersionInfo.createEmpty());
            }
            for (const info of versions) {
                const translations = info.getAllLanguagesForStringValues();
                info.setFileVersion(version.split('-')[0], translations[0]?.lang ?? 1033);
                for (const translation of info.getAllLanguagesForStringValues()) {
                    info.setStringValues(translation, {
                        CompanyName: 'Microsoft Corporation',
                        FileDescription: nameLong,
                        FileVersion: version,
                        InternalName: basename,
                        LegalCopyright: 'Copyright (C) 2026 Microsoft. All rights reserved',
                        OriginalFilename: basename,
                        ProductName: nameLong,
                        ProductVersion: version
                    });
                }
                info.outputToResourceEntries(entries);
            }
        });
    }
}
