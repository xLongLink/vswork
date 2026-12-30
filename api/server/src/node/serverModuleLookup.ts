/* SPDX-License-Identifier: MIT */

import { join } from 'node:path';

import { appRoot } from '@vswork/core/bootstrap-meta.js';
import { devInjectNodeModuleLookupPath } from '@vswork/core/bootstrap-node.js';

export function configureServerModuleLookup(): void {
    if (!process.env['VSCODE_DEV']) {
        delete process.env['VSCODE_DEV_INJECT_NODE_MODULE_LOOKUP_PATH'];
        return;
    }

    const modules = (process.env['VSCODE_DEV_INJECT_NODE_MODULE_LOOKUP_PATH'] ||= join(
        appRoot,
        'build/runtimes/node_modules'
    ));
    devInjectNodeModuleLookupPath(modules);
}
