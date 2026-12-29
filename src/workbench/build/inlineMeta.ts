/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { basename } from 'path';

import { type BuildFile as File } from '@vswork/core/build/buildFiles.ts';
import { mapStreamSync } from '@vswork/core/build/streams.ts';

export interface IInlineMetaContext {
    readonly targetPaths: string[];
    readonly packageJson: string;
}

const packageJsonMarkerId = 'BUILD_INSERT_PACKAGE_CONFIGURATION';

export function inlineMeta(result: NodeJS.ReadableStream, ctx: IInlineMetaContext): NodeJS.ReadWriteStream {
    const marker = `${packageJsonMarkerId}:"${packageJsonMarkerId}"`;
    const fields = JSON.stringify(JSON.parse(ctx.packageJson)).slice(1, -1);
    return result.pipe(
        mapStreamSync((file: File) => {
            if (matchesFile(file, ctx)) {
                const content = file.contents.toString();
                if (content.includes(marker)) {
                    file.contents = Buffer.from(content.replace(marker, () => fields));
                }
            }

            return file;
        })
    );
}

function matchesFile(file: File, ctx: IInlineMetaContext): boolean {
    for (const targetPath of ctx.targetPaths) {
        if (file.basename === basename(targetPath)) {
            // TODO would be nicer to figure out root relative path to not match on false positives
            return true;
        }
    }
    return false;
}
