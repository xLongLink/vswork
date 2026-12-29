/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { sequence } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { getRemoteName, getRemoteServerRootPath } from '@vswork/platform/remote/common/remoteHosts.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

// Commands

export function revealResourcesInOS(
    resources: URI[],
    nativeHostService: INativeHostService,
    workspaceContextService: IWorkspaceContextService
): void {
    if (resources.length) {
        sequence(
            resources.map((r) => () => {
                const localUri = toLocalFileUri(r);
                if (localUri) {
                    nativeHostService.showItemInFolder(localUri.fsPath)?.catch(onUnexpectedError);
                }
                return Promise.resolve();
            })
        )?.catch(onUnexpectedError);
    } else if (workspaceContextService.getWorkspace().folders.length) {
        const localUri = toLocalFileUri(workspaceContextService.getWorkspace().folders[0].uri);
        if (localUri) {
            nativeHostService.showItemInFolder(localUri.fsPath)?.catch(onUnexpectedError);
        }
    }
}

/**
 * Converts a resource URI to a local file URI.
 * For WSL remote resources, constructs a UNC path (e.g. \\wsl$\Ubuntu\...).
 */
function toLocalFileUri(resource: URI): URI | undefined {
    switch (resource.scheme) {
        case Schemas.file:
        case Schemas.vscodeUserData:
            return resource.with({ scheme: Schemas.file });
        case Schemas.vscodeRemote: {
            const remoteName = getRemoteName(resource.authority);
            if (remoteName === 'wsl') {
                const distro = getRemoteServerRootPath(resource.authority);
                if (distro) {
                    return URI.from({ scheme: Schemas.file, authority: 'wsl$', path: `/${distro}${resource.path}` });
                }
            }
            return undefined;
        }
        default:
            return undefined;
    }
}
