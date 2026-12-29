/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from 'path';

import { Logger } from '../../../../automation';
import { installAllHandlers } from '../../utils';

export function setup(logger: Logger) {
    describe('Launch', () => {
        // Shared before/after handling
        installAllHandlers(logger, (opts) => {
            if (opts.userDataDir) {
                return { ...opts, userDataDir: join(opts.userDataDir, 'ø') };
            }
            return opts;
        });

        it('verifies that application launches when user data directory has non-ascii characters', async function () {
            const app = this.app;
            await app.workbench.explorer.openExplorerView();
        });
    });
}
