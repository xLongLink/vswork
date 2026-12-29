/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

import { $ } from 'bun';

import { retryOnTransientSignError } from './sign.ts';

const MACHO_MAGIC_NUMBERS = new Set([
    0xfeedface, // MH_MAGIC (32-bit)
    0xcefaedfe, // MH_CIGAM (32-bit, byte-swapped)
    0xfeedfacf, // MH_MAGIC_64 (64-bit)
    0xcffaedfe, // MH_CIGAM_64 (64-bit, byte-swapped)
    0xcafebabe, // FAT_MAGIC (universal binary)
    0xbebafeca // FAT_CIGAM (universal binary, byte-swapped)
]);

function isMachOBinary(filePath: string): boolean {
    try {
        let fd: number | undefined;
        try {
            fd = fs.openSync(filePath, 'r');
            const buffer = Buffer.alloc(4);
            fs.readSync(fd, buffer, 0, 4, 0);
            const magic = buffer.readUInt32BE(0);
            return MACHO_MAGIC_NUMBERS.has(magic);
        } finally {
            if (fd !== undefined) {
                fs.closeSync(fd);
            }
        }
    } catch {
        return false;
    }
}

async function main(serverDir: string): Promise<void> {
    if (!serverDir || !fs.existsSync(serverDir)) {
        throw new Error('Server directory argument is required');
    }

    const tempDir = process.env['AGENT_TEMPDIRECTORY'];
    if (!tempDir) {
        throw new Error('$AGENT_TEMPDIRECTORY not set');
    }

    const identity = process.env['CODESIGN_IDENTITY'];
    if (!identity) {
        throw new Error('$CODESIGN_IDENTITY not set');
    }

    const keychain = path.join(tempDir, 'buildagent.keychain');
    const baseDir = path.dirname(import.meta.dirname);
    const entitlementsPath = path.join(baseDir, 'darwin', 'entitlements', 'server-entitlements.plist');

    console.log(`Signing Mach-O binaries in: ${serverDir}`);
    for (const entry of fs.readdirSync(serverDir, { withFileTypes: true, recursive: true })) {
        if (entry.isFile()) {
            const filePath = path.join(entry.parentPath, entry.name);
            if (isMachOBinary(filePath)) {
                console.log(`Signing: ${filePath}`);
                // Apple's timestamp service can stall briefly; --force makes signing the same file again safe.
                await retryOnTransientSignError(async () => {
                    const result =
                        await $`codesign --sign ${identity} --keychain ${keychain} --options runtime --timestamp --force --entitlements ${entitlementsPath} ${filePath}`
                            .quiet()
                            .nothrow();
                    if (result.exitCode !== 0) {
                        throw new Error(result.stderr.toString() || `codesign exited with code ${result.exitCode}`);
                    }
                });
            }
        }
    }
}

if (import.meta.main) {
    main(process.argv[2]).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
