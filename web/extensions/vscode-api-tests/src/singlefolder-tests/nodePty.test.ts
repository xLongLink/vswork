/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as fs from 'fs';
import { join } from 'path';

import { env, UIKind } from 'vscode';

suite('Native modules', () => {
    test('can access node-pty module', async function () {
        if (env.uiKind === UIKind.Web) {
            this.skip();
        }
        const nodePtyModules = [
            join(env.appRoot, 'node_modules.asar', 'node-pty'),
            join(env.appRoot, 'node_modules', 'node-pty')
        ];

        for (const modulePath of nodePtyModules) {
            // try to stat and require module
            try {
                await fs.promises.stat(modulePath);
                const nodePty: unknown = require(modulePath);
                assert.ok(nodePty, `Successfully required node-pty from ${modulePath}`);
                return;
            } catch {
                // failed to require, try next
            }
        }
        assert.fail('Failed to find and require node-pty module');
    });
});
