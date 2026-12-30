/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

import { downloadArtifact } from '@electron/get';
import checksums from 'electron/checksums.json' with { type: 'json' };

import product from '../../../product.json' with { type: 'json' };
import { getElectronVersion } from './electronVersion.ts';
const root = path.resolve(import.meta.dirname, '../../..');
const electronVersion = getElectronVersion();

export async function prepareElectron(runtime: string, arch: string, development = false) {
    if (process.platform !== 'linux') throw new Error('Electron builds require Linux.');
    const archive = await downloadArtifact({
        artifactName: 'electron',
        version: electronVersion,
        platform: 'linux',
        arch: arch === 'armhf' ? 'armv7l' : arch,
        checksums
    });
    await new Bun.Archive(Bun.file(archive)).extract(runtime);
    const { rename, rm, chmod } = fs.promises;

    await rename(path.join(runtime, 'electron'), path.join(runtime, product.applicationName));
    await chmod(path.join(runtime, 'chrome-sandbox'), 0o4755);
    if (!development) {
        await rm(path.join(runtime, 'resources', 'default_app.asar'), { force: true });
        await rm(path.join(runtime, 'LICENSE'), { force: true });
        await rm(path.join(runtime, 'version'), { force: true });
    }
    return 'resources/app';
}

if (import.meta.main) {
    const destination = path.join(root, '.build/electron');
    await fs.promises.rm(destination, { recursive: true, force: true, maxRetries: 5 });
    await prepareElectron(destination, process.argv[2] || process.arch, true);
}
