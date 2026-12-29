/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'child_process';
import fs from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { getElectronVersion } from '../../../../../build/lib/electronVersion.ts';
import { fetchGithub, fetchUrl } from '../../../../../build/lib/fetch.ts';
import type { DebianArchString } from './types.ts';

// Based on https://source.chromium.org/chromium/chromium/src/+/main:build/linux/sysroot_scripts/install-sysroot.py.
const URL_PREFIX = 'https://msftelectronbuild.z5.web.core.windows.net';
const URL_PATH = 'sysroots/toolchain';

const sysrootChecksums: Readonly<Record<string, string>> = {
    'aarch64-linux-gnu-glibc-2.28-gcc-10.5.0.tar.gz':
        '38fa5acc4e4f17cb7e3f599b5226a511b22cbdceeb38277d224b45f7280f518f',
    'aarch64-linux-gnu-glibc-2.28-gcc-8.5.0.tar.gz': 'bcff71257397f76a4f7a76bbcfc425b4b60b16449e10b01a2cfce574c21d60da',
    'aarch64-linux-musl-gcc-10.3.0.tar.gz': '58cd59ee4038291fe8a7f4adccac0ecbe8d23cbad1cb650b381e45e7e1e22424',
    'arm-rpi-linux-gnueabihf-glibc-2.28-gcc-10.5.0.tar.gz':
        'a0a1573e93191ae5e3735eb6107f4daeb4be7f99c5af229114d990ac77db33eb',
    'arm-rpi-linux-gnueabihf-glibc-2.28-gcc-8.5.0.tar.gz':
        '375ecbb95c7eed95d6c7918af3c4418f2907e92e2f8d1b827a65bf46a8bbfc74',
    'x86_64-linux-gnu-glibc-2.28-gcc-10.5.0.tar.gz': 'ac4b6b14b4cec027a22a51bbbb049b3504958a78106c8a8d5cec144206b767d1',
    'x86_64-linux-gnu-glibc-2.28-gcc-8.5.0.tar.gz': '1ebb6ef1fe2983269fd0855a88f9c9a37f9b515d16524a9146198e4cabdf34f7'
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function getVSCodeSysroot(arch: DebianArchString, isMusl: boolean = false): Promise<string> {
    let expectedName: string;
    let triple: string;
    const prefix = process.env['VSCODE_SYSROOT_PREFIX'] ?? '-glibc-2.28-gcc-10.5.0';
    switch (arch) {
        case 'amd64':
            expectedName = `x86_64-linux-gnu${prefix}.tar.gz`;
            triple = 'x86_64-linux-gnu';
            break;
        case 'arm64':
            if (isMusl) {
                expectedName = 'aarch64-linux-musl-gcc-10.3.0.tar.gz';
                triple = 'aarch64-linux-musl';
            } else {
                expectedName = `aarch64-linux-gnu${prefix}.tar.gz`;
                triple = 'aarch64-linux-gnu';
            }
            break;
        case 'armhf':
            expectedName = `arm-rpi-linux-gnueabihf${prefix}.tar.gz`;
            triple = 'arm-rpi-linux-gnueabihf';
            break;
    }
    console.log(`Fetching ${expectedName} for ${triple}`);
    const checksumSha256 = sysrootChecksums[expectedName];
    if (!checksumSha256) {
        throw new Error(`Could not find checksum for ${expectedName}`);
    }
    const sysroot = process.env['VSCODE_SYSROOT_DIR'] ?? path.join(tmpdir(), `vscode-${arch}-sysroot`);
    const stamp = path.join(sysroot, '.stamp');
    let result = `${sysroot}/${triple}/${triple}/sysroot`;
    if (isMusl) {
        result = `${sysroot}/output/${triple}`;
    }
    if (fs.existsSync(stamp) && fs.readFileSync(stamp).toString() === expectedName) {
        return result;
    }
    console.log(`Installing ${arch} root image: ${sysroot}`);
    fs.rmSync(sysroot, { recursive: true, force: true });
    fs.mkdirSync(sysroot, { recursive: true });
    const input = await fetchGithub('Microsoft/vscode-linux-build-agent', {
        version: '20260212-405735',
        name: expectedName,
        checksumSha256
    });
    execFileSync('tar', ['-xz', '-C', sysroot], { input });
    fs.writeFileSync(stamp, expectedName);
    return result;
}

export async function getChromiumSysroot(arch: DebianArchString): Promise<string> {
    const sysrootJSONUrl = `https://raw.githubusercontent.com/electron/electron/v${getElectronVersion()}/script/sysroots.json`;
    const sysrootInfo: unknown = JSON.parse((await fetchUrl(sysrootJSONUrl)).toString());
    const sysrootArch = `bullseye_${arch}`;
    const sysrootDict = isRecord(sysrootInfo) && sysrootInfo[sysrootArch];
    if (
        !isRecord(sysrootDict) ||
        typeof sysrootDict.Sha256Sum !== 'string' ||
        typeof sysrootDict.SysrootDir !== 'string' ||
        !/^[a-f0-9]{64}$/.test(sysrootDict.Sha256Sum) ||
        !/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(sysrootDict.SysrootDir)
    )
        throw new Error(`Invalid sysroot metadata for ${sysrootArch}`);
    const sysroot = path.join(tmpdir(), sysrootDict.SysrootDir);
    const tarballSha = sysrootDict.Sha256Sum;
    const url = [URL_PREFIX, URL_PATH, tarballSha].join('/');
    const stamp = path.join(sysroot, '.stamp');
    if (fs.existsSync(stamp) && fs.readFileSync(stamp).toString() === url) {
        return sysroot;
    }

    console.log(`Installing Debian ${arch} root image: ${sysroot}`);
    fs.rmSync(sysroot, { recursive: true, force: true });
    fs.mkdirSync(sysroot);
    const tarball = path.join(sysroot, 'sysroot.tar');
    const contents = await fetchUrl(url, { checksumSha256: tarballSha }, 2);
    fs.writeFileSync(tarball, contents);
    try {
        execFileSync('tar', ['xf', tarball, '-C', sysroot]);
    } finally {
        fs.rmSync(tarball, { force: true });
    }
    fs.writeFileSync(stamp, url);
    return sysroot;
}
