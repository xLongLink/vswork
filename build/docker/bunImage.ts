/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import { $ } from 'bun';

import { getPinnedBunVersion } from '../lib/toolchain.ts';

export async function bunImage(base: string, platform: string[], sudo = false): Promise<string> {
    const version = getPinnedBunVersion(path.resolve(import.meta.dirname, '../..'));
    if (!version) {
        throw new Error('The root package.json must pin bun in its packageManager field.');
    }
    const docker = sudo ? ['sudo', 'docker'] : ['docker'];
    const result =
        await $`${docker} build --quiet ${platform} --build-arg BASE_IMAGE=${base} --build-arg BUN_VERSION=${version} -f builder.Dockerfile .`.cwd(
            import.meta.dirname
        );
    return result.text().trim();
}
