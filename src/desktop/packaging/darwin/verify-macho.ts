/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readdir, realpath, stat } from 'fs/promises';
import path from 'path';

import { createGlobFilter } from '@vswork/core/build/glob.ts';
import { $, file as bunFile } from 'bun';

const MACHO_PREFIX = 'Mach-O ';
const MACHO_64_MAGIC_LE = 0xfeedfacf;
const MACHO_UNIVERSAL_MAGIC_LE = 0xbebafeca;
const MACHO_ARM64_CPU_TYPE = new Set([0x0c000001, 0x0100000c]);
const MACHO_X86_64_CPU_TYPE = new Set([0x07000001, 0x01000007]);

// Files to skip during architecture validation
const isFileSkipped = createGlobFilter(
    [
        // MSAL runtime files are only present in ARM64 builds
        '**/extensions/microsoft-authentication/dist/libmsalruntime.dylib',
        '**/extensions/microsoft-authentication/dist/msal-node-runtime.node',
        // ripgrep-universal: single-arch binaries in per-platform directories
        '**/node_modules/@vscode/ripgrep-universal/bin/darwin-*/**',
        '**/node_modules.asar.unpacked/@vscode/ripgrep-universal/bin/darwin-*/**',
        // OS proxy resolver: universal app has separate x64 and arm64 packages
        '**/node_modules/@vscode/os-proxy-resolver-darwin-*/**',
        '**/node_modules.asar.unpacked/@vscode/os-proxy-resolver-darwin-*/**'
    ],
    false
);

async function validArchitecture(file: string, arch: string): Promise<boolean> {
    const entrySize = 20;
    const header = Buffer.from(
        await bunFile(file)
            .slice(0, 8 + 2 * entrySize)
            .bytes()
    );
    if (header.length < 4) {
        return true;
    }
    const magic = header.readUInt32LE();
    if (magic === MACHO_64_MAGIC_LE) {
        const cpu = header.readUInt32LE(4);
        return (
            (arch === 'arm64' && MACHO_ARM64_CPU_TYPE.has(cpu)) || (arch === 'x64' && MACHO_X86_64_CPU_TYPE.has(cpu))
        );
    }
    if (magic !== MACHO_UNIVERSAL_MAGIC_LE) {
        return true;
    }
    // Java class files share the universal binary magic number.
    const kind = await $`file --brief --no-pad ${file}`.text();
    if (!kind.startsWith(MACHO_PREFIX)) {
        return true;
    }
    assert.equal(header.readUInt32BE(4), 2);
    for (const offset of [8, 8 + entrySize]) {
        const cpu = header.readUInt32LE(offset);
        if (!MACHO_ARM64_CPU_TYPE.has(cpu) && !MACHO_X86_64_CPU_TYPE.has(cpu)) {
            return false;
        }
    }
    return true;
}

async function checkMachOFiles(appPath: string, arch: string) {
    const visited = new Set();
    const invalidFiles: string[] = [];
    const traverse = async (p: string) => {
        p = await realpath(p);
        if (visited.has(p)) {
            return;
        }
        visited.add(p);

        const info = await stat(p);
        if (info.isFile() && !(await validArchitecture(p, arch)) && !isFileSkipped(p)) {
            invalidFiles.push(p);
        }

        if (info.isDirectory()) {
            for (const child of await readdir(p)) {
                await traverse(path.resolve(p, child));
            }
        }
    };
    await traverse(appPath);
    return invalidFiles;
}

const archToCheck = process.argv[2];
assert(process.env['APP_PATH'], 'APP_PATH not set');
assert(
    archToCheck === 'x64' || archToCheck === 'arm64' || archToCheck === 'universal',
    `Invalid architecture ${archToCheck} to check`
);
const invalidFiles = await checkMachOFiles(process.env['APP_PATH'], archToCheck);
if (invalidFiles.length > 0) {
    console.error('\x1b[31mThese files are built for the wrong architecture:\x1b[0m');
    invalidFiles.forEach((file) => console.error(`\x1b[31m${file}\x1b[0m`));
    process.exitCode = 1;
} else {
    console.log('\x1b[32mAll files are valid\x1b[0m');
}
