/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises } from 'fs';

import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { getErrorCode, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { join } from '@vswork/core/common/path.js';
import { Promises } from '@vswork/core/node/pfs.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';

export class LanguagePackCachedDataCleaner extends Disposable {
    private readonly dataMaxAge: number;

    constructor(
        @INativeEnvironmentService
        private readonly environmentService: INativeEnvironmentService,
        @ILogService private readonly logService: ILogService,
        @IProductService productService: IProductService
    ) {
        super();

        this.dataMaxAge =
            productService.quality !== 'stable'
                ? 1000 * 60 * 60 * 24 * 7 // roughly 1 week (insiders)
                : 1000 * 60 * 60 * 24 * 30 * 3; // roughly 3 months (stable)

        // We have no Language pack support for dev version (run from source)
        // So only cleanup when we have a build version.
        if (this.environmentService.isBuilt) {
            const scheduler = this._register(
                new RunOnceScheduler(() => {
                    this.cleanUpLanguagePackCache()?.catch(onUnexpectedError);
                }, 40 * 1000 /* after 40s */)
            );
            scheduler.schedule();
        }
    }

    /**
     * Public for testing.
     */
    async cleanUpLanguagePackCache(): Promise<void> {
        this.logService.trace('[language pack cache cleanup]: Starting to clean up unused language packs.');

        try {
            const installed = new Set<string>();
            const metaData: unknown = JSON.parse(
                await promises.readFile(join(this.environmentService.userDataPath, 'languagepacks.json'), 'utf8')
            );
            if (metaData == null) {
                throw new TypeError('Invalid language pack metadata');
            }
            const packs: [string, unknown][] = Object.entries(metaData);
            for (const [locale, entry] of packs) {
                if (entry == null) {
                    throw new TypeError(`Invalid language pack metadata for ${locale}`);
                }
                const hash = typeof entry === 'object' && 'hash' in entry ? entry.hash : undefined;
                installed.add(`${String(hash)}.${locale}`);
            }

            // Cleanup entries for language packs that aren't installed anymore
            const cacheDir = join(this.environmentService.userDataPath, 'clp');
            const cacheDirExists = await Promises.exists(cacheDir);
            if (!cacheDirExists) {
                return;
            }

            const entries = await Promises.readdir(cacheDir);
            for (const entry of entries) {
                if (installed.has(entry)) {
                    this.logService.trace(
                        `[language pack cache cleanup]: Skipping folder ${entry}. Language pack still in use.`
                    );
                    continue;
                }

                this.logService.trace(`[language pack cache cleanup]: Removing unused language pack: ${entry}`);

                await Promises.rm(join(cacheDir, entry));
            }

            const now = Date.now();
            for (const packEntry of installed) {
                const folder = join(cacheDir, packEntry);
                let entries: string[];
                try {
                    entries = await Promises.readdir(folder);
                } catch (error) {
                    if (getErrorCode(error) === 'ENOENT') {
                        continue;
                    }
                    throw error;
                }
                for (const entry of entries) {
                    if (entry === 'tcf.json') {
                        continue;
                    }

                    const candidate = join(folder, entry);
                    const stat = await promises.stat(candidate);
                    if (stat.isDirectory() && now - stat.mtime.getTime() > this.dataMaxAge) {
                        this.logService.trace(
                            `[language pack cache cleanup]: Removing language pack cache folder: ${join(packEntry, entry)}`
                        );

                        await Promises.rm(candidate);
                    }
                }
            }
        } catch (error) {
            onUnexpectedError(error);
        }
    }
}
