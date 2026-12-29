/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from 'node:fs';
import path from 'node:path';

import { $ } from 'bun';

import { bunImage } from '../../tools/install/bunImage.ts';

const args = process.argv.slice(2);
function option(name: string) {
    const index = args.indexOf(name);
    if (index < 0) {
        return;
    }
    const value = args.splice(index, 2)[1];
    if (!value || value.startsWith('--')) {
        throw new Error(`Missing value for ${name}`);
    }
    return value;
}

const container = option('--container');
if (!container) {
    throw new Error('--container is required');
}
const arch = option('--arch') ?? 'amd64';
const platform = ['--platform', `linux/${arch}`];
const base = `vscodehub.azurecr.io/vscode-linux-build-agent/sanity-tests:${container}-${arch}`;
const windows = process.platform === 'win32';
if (windows && arch !== (process.arch === 'arm64' ? 'arm64' : 'amd64')) {
    await $`docker run --privileged --rm tonistiigi/binfmt --install all`;
}
await $`docker pull ${platform} ${base}`;
const arm32 = arch.startsWith('arm') && !arch.startsWith('arm64');
const image = arm32 ? base : await bunImage(base, platform);
const root = path.resolve(import.meta.dirname, '../../test/sanity');
const run = ['run', '--rm', ...platform, '--volume', `${root}:/root`, '--entrypoint', 'sh'];
const options = ['--shm-size=2g'];
if (!windows && args.includes('--setuid-sandbox')) {
    options.push('--cap-add=SYS_ADMIN');
}
const modules = path.resolve(root, '../../node_modules');
if (!existsSync(path.join(root, 'node_modules/.bun')) && existsSync(path.join(modules, '.bun'))) {
    options.push('--volume', `${modules}:/node_modules:ro`);
}
for (const key of ['GITHUB_ACCOUNT', 'GITHUB_PASSWORD']) {
    if (!windows && process.env[key]) {
        options.push('--env', key);
    }
}
try {
    process.exitCode = await Bun.spawn(
        ['docker', ...run, ...options, image, '/root/containers/entrypoint.sh', ...args],
        { stdio: ['inherit', 'inherit', 'inherit'] }
    ).exited;
} finally {
    if (!windows) {
        const owner = `${process.getuid!()}:${process.getgid!()}`;
        await $`docker ${run} ${image} -c ${`chown -R ${owner} /root`}`.quiet().nothrow();
    }
}
