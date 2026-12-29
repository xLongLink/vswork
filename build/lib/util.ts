/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import { finished } from 'node:stream/promises';
import path from 'path';

import { BuildFile } from './buildFiles.ts';
import { matchesFile } from './fileTransforms.ts';
import { mapStreamSync } from './streams.ts';

const root = path.dirname(path.dirname(import.meta.dirname));

export function packageVariants(name: string) {
    return [name, `${name}-ci`, `${name}-min`, `${name}-min-ci`];
}

export function setExecutableBit(pattern?: string | string[]): NodeJS.ReadWriteStream {
    const matches = pattern && matchesFile(pattern);
    return mapStreamSync<BuildFile, BuildFile>((f) => {
        if (matches && !matches(f)) {
            return f;
        }
        f.mode = 0o755;
        return f;
    });
}

export function updateDependencySourceMaps(baseUrl?: string): NodeJS.ReadWriteStream {
    return mapStreamSync<BuildFile, BuildFile>((file) => {
        if (file.path.endsWith('.js')) {
            const url = baseUrl
                ? `//# sourceMappingURL=${baseUrl}/${path.dirname(file.relative).replaceAll('\\', '/')}/$1`
                : '';
            file.contents = Buffer.from(file.contents.toString().replace(/\n\/\/# sourceMappingURL=(.*)$/gm, url));
        }
        return file;
    });
}

export function rimraf(dir: string) {
    return fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5 });
}

export function streamToPromise(stream: NodeJS.ReadableStream) {
    return finished(stream.resume(), { cleanup: true });
}

export function getVersionedResourcesFolder(platform: string, commit: string): string {
    const productJson = JSON.parse(fs.readFileSync(path.join(root, 'product.json'), 'utf8')) as {
        win32VersionedUpdate?: boolean;
    };
    const useVersionedUpdate = platform === 'win32' && productJson.win32VersionedUpdate;
    return useVersionedUpdate ? commit.substring(0, 10) : '';
}
