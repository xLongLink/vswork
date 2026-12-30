/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '@vswork/core/common/event.js';
import { toSlashes } from '@vswork/core/common/extpath.js';
import { delimiter } from '@vswork/core/common/path.js';
import { isWindows } from '@vswork/core/common/platform.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { IURITransformer } from '@vswork/core/common/uriIpc.js';
import { createURITransformer } from '@vswork/core/common/uriTransformer.js';
import { IFileChange, IWatchOptions } from '@vswork/platform/files/common/files.js';
import { IRecursiveWatcherOptions } from '@vswork/platform/files/common/watcher.js';
import { DiskFileSystemProvider } from '@vswork/platform/files/node/diskFileSystemProvider.js';
import {
    AbstractDiskFileSystemProviderChannel,
    AbstractSessionFileWatcher,
    ISessionFileWatcher
} from '@vswork/platform/files/node/diskFileSystemProviderServer.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { RemoteAgentConnectionContext } from '@vswork/platform/remote/common/remoteAgentEnvironment.js';

import { IServerEnvironmentService } from './serverEnvironmentService.js';

export class RemoteAgentFileSystemProviderChannel extends AbstractDiskFileSystemProviderChannel<RemoteAgentConnectionContext> {
    private readonly uriTransformerCache = new Map<string, IURITransformer>();

    constructor(
        logService: ILogService,
        private readonly environmentService: IServerEnvironmentService
    ) {
        super(new DiskFileSystemProvider(logService), logService);

        this._register(this.provider);
    }

    protected override getUriTransformer(ctx: RemoteAgentConnectionContext): IURITransformer {
        let transformer = this.uriTransformerCache.get(ctx.remoteAuthority);
        if (!transformer) {
            transformer = createURITransformer(ctx.remoteAuthority);
            this.uriTransformerCache.set(ctx.remoteAuthority, transformer);
        }

        return transformer;
    }

    protected override transformIncoming(
        uriTransformer: IURITransformer,
        _resource: UriComponents,
        supportVSCodeResource = false
    ): URI {
        if (supportVSCodeResource && _resource.path === '/vscode-resource' && _resource.query) {
            const query: unknown = JSON.parse(_resource.query);
            if (
                !query ||
                typeof query !== 'object' ||
                !('requestResourcePath' in query) ||
                typeof query.requestResourcePath !== 'string'
            ) {
                throw new Error('Invalid resource path');
            }
            const { requestResourcePath } = query;

            return URI.from({ scheme: 'file', path: requestResourcePath });
        }

        return URI.revive(uriTransformer.transformIncoming(_resource));
    }

    //#region File Watching

    protected createSessionFileWatcher(
        uriTransformer: IURITransformer,
        emitter: Emitter<IFileChange[] | string>
    ): ISessionFileWatcher {
        return new SessionFileWatcher(uriTransformer, emitter, this.logService, this.environmentService);
    }

    //#endregion
}

class SessionFileWatcher extends AbstractSessionFileWatcher {
    constructor(
        uriTransformer: IURITransformer,
        sessionEmitter: Emitter<IFileChange[] | string>,
        logService: ILogService,
        environmentService: IServerEnvironmentService
    ) {
        super(uriTransformer, sessionEmitter, logService, environmentService);
    }

    protected override getRecursiveWatcherOptions(
        environmentService: IServerEnvironmentService
    ): IRecursiveWatcherOptions | undefined {
        const fileWatcherPolling = environmentService.args['file-watcher-polling'];
        if (fileWatcherPolling) {
            const segments = fileWatcherPolling.split(delimiter);
            const pollingInterval = Number(segments[0]);
            if (pollingInterval > 0) {
                const usePolling = segments.length > 1 ? segments.slice(1) : true;
                return { usePolling, pollingInterval };
            }
        }

        return undefined;
    }

    protected override getExtraExcludes(
        environmentService: IServerEnvironmentService,
        opts: IWatchOptions
    ): string[] | undefined {
        if (environmentService.extensionsPath) {
            // when opening the $HOME folder, we end up watching the extension folder
            // so simply exclude watching the extensions folder
            if (opts.recursive) {
                // Use a literal directory exclude for recursive (Parcel) watches so it is
                // handled via ignorePaths instead of compiling an absolute glob regex.
                return [environmentService.extensionsPath];
            }

            // Non-recursive (Node.js) watches evaluate excludes via glob matching, so
            // keep the `/**` suffix to suppress descendant events as well.
            const extensionsPath = isWindows
                ? toSlashes(environmentService.extensionsPath)
                : environmentService.extensionsPath;
            return [extensionsPath.endsWith('/') ? `${extensionsPath}**` : `${extensionsPath}/**`];
        }

        return undefined;
    }
}
