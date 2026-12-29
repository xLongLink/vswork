/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'node:fs';
import path from 'node:path';

import { fetchUrl } from '@vswork/core/build/fetch.ts';

import { getServerNodeVersion } from './nodeVersion.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const nodeVersion = getServerNodeVersion(REPO_ROOT);
const nodeChecksums: Readonly<Record<string, string>> = {
    'darwin-arm64': 'ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd',
    'darwin-x64': '977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7',
    'linux-arm64': '261af2af250dfd7e9f25cf151d1b2713a0adf8f10a9ad116c4947f68627affe8',
    'linux-x64': '061ec3e3062115705b56b51fa9cc330ab50d34b6969387d4e4b1a50c6809acc2',
    'win32-arm64': '172e320db179ce416fc012b96b9917dacfb442beb081de57c4deaed7b5a24644',
    'win32-x64': '86fc4785327db5f5c7558dc6156c543b433c313e813a222e088086222ab4afa6'
};
const { platform, arch } = process;

// WSL1 binfmt_elf rejects PT_LOAD segments with p_align > PAGE_SIZE (0x1000).
// Node 24 linux-x64 ships an `lpstub` LOAD segment aligned to 2 MiB for hugepage
// remapping; clamp it so the binary still loads under WSL1.
function patchElfLoadAlign(buf: Buffer): void {
    if (buf.length < 64) {
        return;
    }
    if (buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) {
        return;
    }
    if (buf[4] !== 2 /* ELFCLASS64 */ || buf[5] !== 1 /* ELFDATA2LSB */) {
        return;
    }
    const e_phoff = Number(buf.readBigUInt64LE(0x20));
    const e_phentsize = buf.readUInt16LE(0x36);
    const e_phnum = buf.readUInt16LE(0x38);
    if (e_phentsize !== 56) {
        return;
    }
    const PT_LOAD = 1;
    const MAX_ALIGN = 0x1000n;
    for (let i = 0; i < e_phnum; i++) {
        const off = e_phoff + i * e_phentsize;
        if (off + e_phentsize > buf.length) {
            break;
        }
        if (buf.readUInt32LE(off) !== PT_LOAD) {
            continue;
        }
        if (buf.readBigUInt64LE(off + 48) > MAX_ALIGN) {
            buf.writeBigUInt64LE(MAX_ALIGN, off + 48);
        }
    }
}

export async function ensureNode() {
    const nodePath = path.join(REPO_ROOT, '.build', 'node', `v${nodeVersion}`, `${platform}-${arch}`);

    const executable = platform === 'win32' ? 'node.exe' : 'node';
    const target = path.join(nodePath, executable);
    if (fs.existsSync(target)) return nodePath;
    const contents = await nodejs();
    fs.mkdirSync(nodePath, { recursive: true });
    const temp = target + '.' + process.pid + '.tmp';
    try {
        fs.writeFileSync(temp, contents, { mode: 0o755 });
        fs.renameSync(temp, target);
    } finally {
        fs.rmSync(temp, { force: true });
    }
    return nodePath;
}

async function nodejs(): Promise<Buffer> {
    if (nodeVersion !== '24.22.3') {
        throw new Error(`Update server runtime checksums for Node.js ${nodeVersion}`);
    }
    const name = platform === 'win32' ? `win-${arch}/node.exe` : `node-v${nodeVersion}-${platform}-${arch}.tar.gz`;
    const checksumSha256 = nodeChecksums[`${platform}-${arch}`];
    if (!checksumSha256) {
        throw new Error(`No pinned SHA-256 for Node.js ${nodeVersion}/${name}`);
    }
    const archive = await fetchUrl(`https://nodejs.org/dist/v${nodeVersion}/${name}`, { checksumSha256 });
    if (platform === 'win32') return archive;
    const entry = name.slice(0, -'.tar.gz'.length) + '/bin/node';
    const binary = (await new Bun.Archive(archive).files(entry)).get(entry);
    if (!binary) throw new Error(`Missing ${entry} in ${name}`);
    const contents = Buffer.from(await binary.arrayBuffer());
    if (platform === 'linux' && arch === 'x64') patchElfLoadAlign(contents);
    return contents;
}

if (import.meta.main) await ensureNode();
