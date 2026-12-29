/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import type * as http from 'http';

import { handleAsync, onUnexpectedError } from '@vswork/core/common/errors.js';
import { URI } from '@vswork/core/common/uri.js';

import { ILogService } from '../../log/common/log.js';
import { IOpenWindowOptions, IWindowOpenable } from '../../window/common/window.js';
import { hasWorkspaceFileExtension } from '../../workspace/common/workspace.js';

export interface OpenCommandPipeArgs {
    type: 'open';
    fileURIs?: string[];
    folderURIs?: string[];
    forceNewWindow?: boolean;
    diffMode?: boolean;
    mergeMode?: boolean;
    addMode?: boolean;
    removeMode?: boolean;
    gotoLineMode?: boolean;
    forceReuseWindow?: boolean;
    waitMarkerFilePath?: string;
    remoteAuthority?: string | null;
}

export interface OpenExternalCommandPipeArgs {
    type: 'openExternal';
    uris: string[];
}

export interface StatusPipeArgs {
    type: 'status';
}

export interface ExtensionManagementPipeArgs {
    type: 'extensionManagement';
    list?: { showVersions?: boolean; category?: string };
    install?: string[];
    uninstall?: string[];
    force?: boolean;
}

export interface ClipboardPipeArgs {
    type: 'clipboard';
    content: string;
}

export type PipeCommand =
    | OpenCommandPipeArgs
    | StatusPipeArgs
    | OpenExternalCommandPipeArgs
    | ExtensionManagementPipeArgs
    | ClipboardPipeArgs;

export interface ICommandsExecuter {
    executeCommand<T>(id: string, ...args: unknown[]): Promise<T>;
}

export class CLIServerBase {
    private _server: http.Server | undefined = undefined;
    private _disposed = false;

    constructor(
        private readonly _commands: ICommandsExecuter,
        private readonly logService: ILogService,
        private readonly _ipcHandlePath: string
    ) {
        this.setup()?.catch(onUnexpectedError);
    }

    public get ipcHandlePath() {
        return this._ipcHandlePath;
    }

    private async setup(): Promise<void> {
        try {
            const http = await import('http');
            if (this._disposed) {
                return;
            }
            this._server = http.createServer((req, res) => this.onRequest(req, res));
            try {
                this._server.listen(this.ipcHandlePath);
                this._server.on('error', (err) => this.logService.error(err));
            } catch {
                this.logService.error('Could not start open from terminal server.');
            }
        } catch (error) {
            this.logService.error('Error setting up CLI server', error);
        }
    }

    private onRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
        const sendResponse = (statusCode: number, returnObj: string | undefined) => {
            res.writeHead(statusCode, { 'content-type': 'application/json' });
            res.end(JSON.stringify(returnObj || null), (err?: Error) => {
                if (err) {
                    this.logService.error(err);
                }
            }); // CodeQL [SM01524] Only the message portion of errors are passed in.
        };

        const chunks: string[] = [];
        req.setEncoding('utf8');
        req.on('data', (d: string) => chunks.push(d));
        req.on(
            'end',
            handleAsync(async () => {
                try {
                    const data = JSON.parse(chunks.join('')) as PipeCommand;
                    const type = data.type;
                    let returnObj: string | undefined;
                    switch (type) {
                        case 'open':
                            this.open(data);
                            break;
                        case 'openExternal':
                            returnObj = await this.openExternal(data);
                            break;
                        case 'status':
                            returnObj = await this.getStatus();
                            break;
                        case 'extensionManagement':
                            returnObj = await this.manageExtensions(data);
                            break;
                        case 'clipboard':
                            returnObj = await this.clipboard(data);
                            break;
                        default:
                            sendResponse(404, `Unknown message type: ${String(type)}`);
                            return;
                    }
                    sendResponse(200, returnObj);
                } catch (e) {
                    const message = e instanceof Error ? e.message : JSON.stringify(e);
                    sendResponse(500, message);
                    this.logService.error('Error while processing pipe request', e);
                }
            })
        );
    }

    private open(data: OpenCommandPipeArgs): void {
        const {
            fileURIs,
            folderURIs,
            forceNewWindow,
            diffMode,
            mergeMode,
            addMode,
            removeMode,
            forceReuseWindow,
            gotoLineMode,
            waitMarkerFilePath,
            remoteAuthority
        } = data;
        const urisToOpen: IWindowOpenable[] = [];
        if (Array.isArray(folderURIs)) {
            for (const s of folderURIs) {
                try {
                    urisToOpen.push({ folderUri: URI.parse(s) });
                } catch {
                    // ignore
                }
            }
        }
        if (Array.isArray(fileURIs)) {
            for (const s of fileURIs) {
                try {
                    if (hasWorkspaceFileExtension(s)) {
                        urisToOpen.push({ workspaceUri: URI.parse(s) });
                    } else {
                        urisToOpen.push({ fileUri: URI.parse(s) });
                    }
                } catch {
                    // ignore
                }
            }
        }
        const waitMarkerFileURI = waitMarkerFilePath ? URI.file(waitMarkerFilePath) : undefined;
        const preferNewWindow = !forceReuseWindow && !waitMarkerFileURI && !addMode && !removeMode;
        const windowOpenArgs: IOpenWindowOptions = {
            forceNewWindow,
            diffMode,
            mergeMode,
            addMode,
            removeMode,
            gotoLineMode,
            forceReuseWindow,
            preferNewWindow,
            waitMarkerFileURI,
            remoteAuthority
        };
        this._commands.executeCommand('_remoteCLI.windowOpen', urisToOpen, windowOpenArgs)?.catch(onUnexpectedError);
    }

    private async openExternal(data: OpenExternalCommandPipeArgs): Promise<undefined> {
        for (const uriString of data.uris) {
            const uri = URI.parse(uriString);
            if (uri.scheme === 'file') {
                // skip file:// uris, they refer to the file system of the remote that have no meaning on the local machine
                continue;
            }
            await this._commands.executeCommand('_remoteCLI.openExternal', uriString); // always send the string, workaround for #112577
        }
    }

    private async manageExtensions(data: ExtensionManagementPipeArgs): Promise<string | undefined> {
        const toExtOrVSIX = (inputs: string[] | undefined) =>
            inputs?.map((input) => (/\.vsix$/i.test(input) ? URI.parse(input) : input));
        const commandArgs = {
            list: data.list,
            install: toExtOrVSIX(data.install),
            uninstall: toExtOrVSIX(data.uninstall),
            force: data.force
        };
        return await this._commands.executeCommand<string | undefined>('_remoteCLI.manageExtensions', commandArgs);
    }

    private async getStatus(): Promise<string | undefined> {
        return await this._commands.executeCommand<string | undefined>('_remoteCLI.getSystemStatus');
    }

    private async clipboard(data: ClipboardPipeArgs): Promise<undefined> {
        return await this._commands.executeCommand('_remoteCLI.setClipboard', data.content);
    }

    dispose(): void {
        this._disposed = true;
        this._server?.close();

        if (this._ipcHandlePath && process.platform !== 'win32' && fs.existsSync(this._ipcHandlePath)) {
            fs.unlinkSync(this._ipcHandlePath);
        }
    }
}
