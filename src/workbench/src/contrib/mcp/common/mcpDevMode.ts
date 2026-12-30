/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { equals as arraysEqual } from '@vswork/core/common/arrays.js';
import { Throttler } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import * as glob from '@vswork/core/common/glob.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { autorun, derivedOpts } from '@vswork/core/common/observable.js';
import { FileSystemProviderCapabilities, IFileService } from '@vswork/platform/files/common/files.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IMcpRegistry } from './mcpRegistryTypes.js';
import { IMcpServer } from './mcpTypes.js';

export class McpDevModeServerAttache extends Disposable {
    constructor(
        server: IMcpServer,
        @IMcpRegistry registry: IMcpRegistry,
        @IFileService fileService: IFileService,
        @IWorkspaceContextService workspaceContextService: IWorkspaceContextService
    ) {
        super();

        const workspaceFolder = server
            .readDefinitions()
            .map(
                ({ collection }) =>
                    collection?.presentation?.origin &&
                    workspaceContextService.getWorkspaceFolder(collection.presentation?.origin)?.uri
            );

        const restart = async () => {
            await server.stop();
            await server.start();
        };

        // 1. Auto-start the server
        let didAutoStart = false;
        this._register(
            autorun((reader) => {
                const defs = server.readDefinitions().read(reader);
                if (!defs.collection || !defs.server || !defs.server.devMode) {
                    didAutoStart = false;
                    return;
                }

                // don't keep trying to start the server unless it's a new server or devmode is newly turned on
                if (didAutoStart) {
                    return;
                }

                const delegates = registry.delegates.read(reader);
                if (!delegates.some((d) => d.canStart(defs.collection!, defs.server!))) {
                    return;
                }

                server.start()?.catch(onUnexpectedError);
                didAutoStart = true;
            })
        );

        // 2. Watch for file changes
        const watchObs = derivedOpts<string[] | undefined>({ equalsFn: arraysEqual }, (reader) => {
            const def = server.readDefinitions().read(reader);
            const watch = def.server?.devMode?.watch;
            return typeof watch === 'string' ? [watch] : watch;
        });

        const restartScheduler = this._register(new Throttler());

        this._register(
            autorun((reader) => {
                const pattern = watchObs.read(reader);
                const wf = workspaceFolder.read(reader);
                if (!pattern || !wf) {
                    return;
                }

                const includes = pattern.filter((p) => !p.startsWith('!'));
                const excludes = pattern.filter((p) => p.startsWith('!')).map((p) => p.slice(1));
                reader.store.add(fileService.watch(wf, { excludes: [], recursive: true }));

                const ignoreCase = !fileService.hasCapability(wf, FileSystemProviderCapabilities.PathCaseSensitive);
                const includeParse = includes.map((p) => glob.parse({ base: wf.fsPath, pattern: p }, { ignoreCase }));
                const excludeParse = excludes.map((p) => glob.parse({ base: wf.fsPath, pattern: p }, { ignoreCase }));
                reader.store.add(
                    fileService.onDidFilesChange((e) => {
                        for (const change of [e.rawAdded, e.rawDeleted, e.rawUpdated]) {
                            for (const uri of change) {
                                if (
                                    includeParse.some((i) => i(uri.fsPath)) &&
                                    !excludeParse.some((e) => e(uri.fsPath))
                                ) {
                                    restartScheduler.queue(restart)?.catch(onUnexpectedError);
                                    break;
                                }
                            }
                        }
                    })
                );
            })
        );
    }
}
