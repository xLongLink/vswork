/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'path';

import { readNativeBuildConfig } from '../../../tools/install/nativeBuildEnv.ts';

export function getServerNodeVersion(rootDir: string): string {
    const remote = path.join(rootDir, 'build/runtimes');
    const config = readNativeBuildConfig(remote);
    if (config?.runtime !== 'node' || !config.target) {
        throw new Error(
            `The nativeBuild field of ${path.join(remote, 'package.json')} must have the runtime "node" and a version.`
        );
    }
    return config.target;
}
