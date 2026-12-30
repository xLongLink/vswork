/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { encodeBase64, VSBuffer } from '@vswork/core/common/buffer.js';
import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { getMediaOrTextMime } from '@vswork/core/common/mime.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isUriComponents, URI } from '@vswork/core/common/uri.js';
import { IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';

import { AGENT_HOST_SCHEME, toAgentHostUri } from '../../agentHost/common/agentHostUri.js';
import { IBrowserResourceService } from '../../files/common/browserResourceService.js';
import { FileOperationError, FileOperationResult, IFileContent, IFileService } from '../../files/common/files.js';
import { IMainProcessService } from '../../ipc/common/mainProcessService.js';
import {
    NODE_REMOTE_RESOURCE_CHANNEL_NAME,
    NODE_REMOTE_RESOURCE_IPC_METHOD_NAME,
    NodeRemoteResourceResponse
} from '../common/electronRemoteResources.js';

export class ElectronRemoteResourceLoader extends Disposable {
    constructor(
        private readonly windowId: number,
        @IMainProcessService mainProcessService: IMainProcessService,
        @IFileService private readonly fileService: IFileService,
        @IBrowserResourceService
        private readonly browserResourceService: IBrowserResourceService
    ) {
        super();

        const request = (uri: URI) => this.doRequest(uri);
        function call<T>(_: unknown, command: string, arg?: unknown): Promise<T>;
        function call(_: unknown, command: string, arg?: unknown): Promise<unknown> {
            if (command !== NODE_REMOTE_RESOURCE_IPC_METHOD_NAME) {
                throw new Error(`Call not found: ${command}`);
            }
            if (!Array.isArray(arg) || !isUriComponents(arg[0])) {
                throw new Error('Expected a resource URI');
            }
            return request(URI.revive(arg[0]));
        }
        const channel: IServerChannel = {
            listen<T>(_: unknown, event: string): Event<T> {
                throw new Error(`Event not found: ${event}`);
            },

            call
        };

        mainProcessService.registerChannel(NODE_REMOTE_RESOURCE_CHANNEL_NAME, channel);
    }

    private async doRequest(uri: URI): Promise<NodeRemoteResourceResponse> {
        if (uri.scheme !== Schemas.vscodeManagedRemoteResource || uri.authority !== `window:${this.windowId}`) {
            return { statusCode: 404, body: '' };
        }
        const params = new URLSearchParams(uri.query);
        const resourceId = params.get('resourceId');
        if (resourceId !== null) {
            try {
                const result = await this.browserResourceService.read(resourceId);
                return result
                    ? { statusCode: 200, body: encodeBase64(result.content), mimeType: result.mimeType }
                    : { statusCode: 404, body: '' };
            } catch (error) {
                return {
                    statusCode:
                        error instanceof FileOperationError &&
                        error.fileOperationResult === FileOperationResult.FILE_NOT_FOUND
                            ? 404
                            : 500,
                    body: encodeBase64(VSBuffer.fromString(toErrorMessage(error)))
                };
            }
        }
        const authority = params.get('authority');
        if (!authority) {
            return { statusCode: 404, body: '' };
        }

        let content: IFileContent;
        try {
            const actual =
                params.get('scheme') === AGENT_HOST_SCHEME
                    ? toAgentHostUri(URI.from({ scheme: Schemas.file, path: uri.path }), authority)
                    : uri.with({ scheme: Schemas.vscodeRemote, authority, query: '' });
            content = await this.fileService.readFile(actual);
        } catch (e) {
            const str = encodeBase64(VSBuffer.fromString(toErrorMessage(e)));
            if (e instanceof FileOperationError && e.fileOperationResult === FileOperationResult.FILE_NOT_FOUND) {
                return { statusCode: 404, body: str };
            } else {
                return { statusCode: 500, body: str };
            }
        }

        const mimeType = uri.path && getMediaOrTextMime(uri.path);
        return { statusCode: 200, body: encodeBase64(content.value), mimeType };
    }

    public getResourceUriProvider() {
        return (uri: URI) =>
            uri.with({
                scheme: Schemas.vscodeManagedRemoteResource,
                authority: `window:${this.windowId}`,
                query: new URLSearchParams({ authority: uri.authority, scheme: uri.scheme }).toString()
            });
    }
}

export function createBrowserResourceUriProvider(windowId: number): (resourceId: string, resource: URI) => URI {
    return (resourceId, resource) =>
        resource.with({
            scheme: Schemas.vscodeManagedRemoteResource,
            authority: `window:${windowId}`,
            query: new URLSearchParams({ resourceId }).toString()
        });
}
