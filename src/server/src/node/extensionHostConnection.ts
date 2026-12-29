/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import * as net from 'net';
import type { Duplex } from 'node:stream';

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, MutableDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { FileAccess } from '@vswork/core/common/network.js';
import { delimiter, join } from '@vswork/core/common/path.js';
import { IProcessEnvironment, isWindows } from '@vswork/core/common/platform.js';
import { removeDangerousEnvVariables } from '@vswork/core/common/processes.js';
import { createRandomIPCHandle, NodeSocket } from '@vswork/core/parts/ipc/node/ipc.net.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    IExtHostReadyMessage,
    IExtHostReduceGraceTimeMessage,
    IExtHostSocketMessage,
    SocketExtHostConnection,
    writeExtHostConnection
} from '@vswork/platform/extensions/common/extensionHostEnv.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IRemoteExtensionHostStartParams } from '@vswork/platform/remote/common/remoteAgentConnection.js';
import { getResolvedShellEnv } from '@vswork/platform/shell/node/shellEnv.js';

import { IExtensionHostStatusService } from './extensionHostStatusService.js';
import { getNLSConfiguration } from './remoteLanguagePacks.js';
import { IServerEnvironmentService } from './serverEnvironmentService.js';

export async function buildUserEnvironment(
    startParamsEnv: { [key: string]: string | null } = {},
    withUserShellEnvironment: boolean,
    language: string,
    environmentService: IServerEnvironmentService,
    logService: ILogService,
    configurationService: IConfigurationService
): Promise<IProcessEnvironment> {
    const nlsConfig = await getNLSConfiguration(language, environmentService.userDataPath);

    let userShellEnv: typeof process.env = {};
    if (withUserShellEnvironment) {
        try {
            userShellEnv = await getResolvedShellEnv(
                configurationService,
                logService,
                environmentService.args,
                process.env
            );
        } catch (error) {
            logService.error('ExtensionHostConnection#buildUserEnvironment resolving shell environment failed', error);
        }
    }

    const processEnv = process.env;

    const env: IProcessEnvironment = {
        ...processEnv,
        ...userShellEnv,
        ...startParamsEnv,
        VSCODE_ESM_ENTRYPOINT: 'vs/workbench/api/node/extensionHostProcess',
        VSCODE_HANDLES_UNCAUGHT_ERRORS: 'true',
        VSCODE_NLS_CONFIG: JSON.stringify(nlsConfig)
    };

    const binFolder = environmentService.isBuilt
        ? join(environmentService.appRoot, 'bin')
        : join(environmentService.appRoot, 'src', 'server', 'resources', 'bin-dev');
    const remoteCliBinFolder = join(binFolder, 'remote-cli'); // contains the `code` command that can talk to the remote server

    let PATH = readCaseInsensitive(env, 'PATH');
    if (PATH) {
        PATH = remoteCliBinFolder + delimiter + PATH;
    } else {
        PATH = remoteCliBinFolder;
    }
    setCaseInsensitive(env, 'PATH', PATH);

    if (!environmentService.args['without-browser-env-var']) {
        env.BROWSER = join(binFolder, 'helpers', isWindows ? 'browser.cmd' : 'browser.sh'); // a command that opens a browser on the local machine
    }

    env.VSCODE_RECONNECTION_GRACE_TIME = String(environmentService.reconnectionGraceTime);
    logService.trace(
        `[reconnection-grace-time] Setting VSCODE_RECONNECTION_GRACE_TIME env var for extension host: ${environmentService.reconnectionGraceTime}ms (${Math.floor(environmentService.reconnectionGraceTime / 1000)}s)`
    );

    removeNulls(env);
    return env;
}

class ConnectionData {
    constructor(
        public readonly socket: NodeSocket<Duplex>,
        public readonly initialDataChunk: VSBuffer
    ) {}
}

export class ExtensionHostConnection extends Disposable {
    private _onClose = this._register(new Emitter<void>());
    readonly onClose: Event<void> = this._onClose.event;

    private readonly _forwarding = this._register(new MutableDisposable());
    private _disposed: boolean;
    private _remoteAddress: string;
    private _extensionHostProcess: cp.ChildProcess | null;
    private _connectionData: ConnectionData | null;

    constructor(
        private readonly _reconnectionToken: string,
        remoteAddress: string,
        socket: NodeSocket<Duplex>,
        initialDataChunk: VSBuffer,
        @IServerEnvironmentService
        private readonly _environmentService: IServerEnvironmentService,
        @ILogService private readonly _logService: ILogService,
        @IExtensionHostStatusService
        private readonly _extensionHostStatusService: IExtensionHostStatusService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService
    ) {
        super();
        this._disposed = false;
        this._remoteAddress = remoteAddress;
        this._extensionHostProcess = null;
        this._connectionData = new ConnectionData(socket, initialDataChunk);

        this._log(`New connection established.`);
    }

    override dispose(): void {
        this._cleanResources();
        super.dispose();
    }

    private get _logPrefix(): string {
        return `[${this._remoteAddress}][${this._reconnectionToken.substr(0, 8)}][ExtensionHostConnection] `;
    }

    private _log(_str: string): void {
        this._logService.info(`${this._logPrefix}${_str}`);
    }

    private _logError(_str: string): void {
        this._logService.error(`${this._logPrefix}${_str}`);
    }

    private async _sendSocketToExtensionHost(
        child: cp.ChildProcess,
        { socket, initialDataChunk }: ConnectionData
    ): Promise<void> {
        const msg: IExtHostSocketMessage = {
            type: 'VSCODE_EXTHOST_IPC_SOCKET',
            initialDataChunk: Buffer.from(initialDataChunk.buffer).toString('base64')
        };
        const stream = socket.socket;
        this._forwarding.clear();
        if (stream instanceof net.Socket && !(isWindows && this._environmentService.args['socket-path'])) {
            await socket.drain();
            child.send(msg, stream);
            return;
        }

        // Keep WebSocket framing and compression in the server. The child receives
        // the same byte stream on every connection, including after a reconnect.
        const { namedPipeServer, pipeName } = await this._listenOnPipe();
        let peer: net.Socket | undefined;
        const forwarding = toDisposable(() => {
            namedPipeServer.close();
            peer?.destroy();
            socket.dispose();
        });
        this._forwarding.value = forwarding;
        if (this._disposed || stream.destroyed) {
            forwarding.dispose();
            return;
        }
        stream.once('close', () => forwarding.dispose());
        namedPipeServer.once('connection', (pipe) => {
            namedPipeServer.close();
            peer = pipe;
            pipe.on('error', () => forwarding.dispose());
            pipe.on('close', () => forwarding.dispose());
            stream.pipe(pipe).pipe(stream);
        });
        child.send({ ...msg, pipeName }, (error) => {
            if (error) {
                forwarding.dispose();
                this._logService.error(error);
            }
        });
    }

    public shortenReconnectionGraceTimeIfNecessary(): void {
        if (!this._extensionHostProcess) {
            return;
        }
        const msg: IExtHostReduceGraceTimeMessage = { type: 'VSCODE_EXTHOST_IPC_REDUCE_GRACE_TIME' };
        this._extensionHostProcess.send(msg);
    }

    public acceptReconnection(remoteAddress: string, _socket: NodeSocket<Duplex>, initialDataChunk: VSBuffer): void {
        this._remoteAddress = remoteAddress;
        this._log(`The client has reconnected.`);
        const connectionData = new ConnectionData(_socket, initialDataChunk);

        if (!this._extensionHostProcess || this._connectionData) {
            // The extension host didn't even start up yet
            this._connectionData?.socket.dispose();
            this._connectionData = connectionData;
            return;
        }

        this._sendSocketToExtensionHost(this._extensionHostProcess, connectionData)?.catch(onUnexpectedError);
    }

    private _cleanResources(): void {
        if (this._disposed) {
            // already called
            return;
        }
        this._disposed = true;
        if (this._connectionData) {
            this._connectionData.socket.end();
            this._connectionData = null;
        }
        if (this._extensionHostProcess) {
            this._extensionHostProcess.kill();
            this._extensionHostProcess = null;
        }
        this._onClose.fire(undefined);
    }

    public async start(startParams: IRemoteExtensionHostStartParams): Promise<void> {
        try {
            let execArgv: string[] = process.execArgv
                ? process.execArgv.filter((a) => !/^--inspect(-brk)?=/.test(a))
                : [];
            if (startParams.port && !('pkg' in process && process.pkg)) {
                execArgv = [
                    `--inspect${startParams.break ? '-brk' : ''}=${startParams.port}`,
                    '--experimental-network-inspection'
                ];
            }

            this._log(`Starting extension host process...`);

            const env = await buildUserEnvironment(
                startParams.env,
                true,
                startParams.language,
                this._environmentService,
                this._logService,
                this._configurationService
            );
            removeDangerousEnvVariables(env);

            writeExtHostConnection(new SocketExtHostConnection(), env);
            const opts = { env, execArgv, silent: true };

            // Refs https://github.com/microsoft/vscode/issues/189805
            opts.execArgv.unshift('--dns-result-order=ipv4first');

            // Run Extension Host as fork of current process
            const args = ['--type=extensionHost', `--transformURIs`];
            const useHostProxy = this._environmentService.args['use-host-proxy'];
            args.push(`--useHostProxy=${useHostProxy ? 'true' : 'false'}`);
            if (this._configurationService.getValue<boolean>('extensions.supportNodeGlobalNavigator')) {
                args.push('--supportGlobalNavigator');
            }
            this._extensionHostProcess = cp.fork(FileAccess.asFileUri('bootstrap-fork').fsPath, args, opts);
            const pid = this._extensionHostProcess.pid;
            this._log(`<${pid}> Launched Extension Host Process.`);

            // Catch all output coming from the extension host process
            this._extensionHostProcess.stdout!.setEncoding('utf8');
            this._extensionHostProcess.stderr!.setEncoding('utf8');
            const onStdout = Event.fromNodeEventEmitter<string>(this._extensionHostProcess.stdout!, 'data');
            const onStderr = Event.fromNodeEventEmitter<string>(this._extensionHostProcess.stderr!, 'data');
            this._register(onStdout((e) => this._log(`<${pid}> ${e}`)));
            this._register(onStderr((e) => this._log(`<${pid}><stderr> ${e}`)));

            // Lifecycle
            this._extensionHostProcess.on('error', (err) => {
                this._logError(`<${pid}> Extension Host Process had an error`);
                this._logService.error(err);
                this._cleanResources();
            });

            this._extensionHostProcess.on('exit', (code: number, signal: string) => {
                this._extensionHostStatusService.setExitInfo(this._reconnectionToken, { code, signal });
                this._log(`<${pid}> Extension Host Process exited with code: ${code}, signal: ${signal}.`);
                this._cleanResources();
            });

            const messageListener = (msg: IExtHostReadyMessage) => {
                if (msg.type === 'VSCODE_EXTHOST_IPC_READY') {
                    this._extensionHostProcess!.removeListener('message', messageListener);
                    this._sendSocketToExtensionHost(this._extensionHostProcess!, this._connectionData!)?.catch(
                        onUnexpectedError
                    );
                    this._connectionData = null;
                }
            };
            this._extensionHostProcess.on('message', messageListener);
        } catch (error) {
            this._logError(`Failed to start extension host process`);
            this._logService.error(error instanceof Error ? error : String(error));
            this._cleanResources();
        }
    }

    private _listenOnPipe(): Promise<{ pipeName: string; namedPipeServer: net.Server }> {
        return new Promise<{ pipeName: string; namedPipeServer: net.Server }>((resolve, reject) => {
            const pipeName = createRandomIPCHandle();

            const namedPipeServer = net.createServer();
            namedPipeServer.on('error', reject);
            namedPipeServer.listen(pipeName, () => {
                namedPipeServer?.removeListener('error', reject);
                resolve({ pipeName, namedPipeServer });
            });
        });
    }
}

function readCaseInsensitive(env: { [key: string]: string | undefined }, key: string): string | undefined {
    const pathKeys = Object.keys(env).filter((k) => k.toLowerCase() === key.toLowerCase());
    const pathKey = pathKeys.length > 0 ? pathKeys[0] : key;
    return env[pathKey];
}

function setCaseInsensitive(env: { [key: string]: unknown }, key: string, value: string): void {
    const pathKeys = Object.keys(env).filter((k) => k.toLowerCase() === key.toLowerCase());
    const pathKey = pathKeys.length > 0 ? pathKeys[0] : key;
    env[pathKey] = value;
}

function removeNulls(env: { [key: string]: unknown }): void {
    // Don't delete while iterating the object itself
    for (const key of Object.keys(env)) {
        if (env[key] === null) {
            delete env[key];
        }
    }
}
