/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise } from '@vswork/core/common/async.js';
import { Disposable, DisposableMap, IDisposable } from '@vswork/core/common/lifecycle.js';
import { ISocket } from '@vswork/core/parts/ipc/common/ipc.net.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import {
    connectRemoteAgentTunnel,
    IAddress,
    IAddressProvider,
    IConnectionOptions
} from '@vswork/platform/remote/common/remoteAgentConnection.js';
import { IRemoteConnectionData, RemoteConnectionType } from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import { IRemoteSocketFactoryService } from '@vswork/platform/remote/common/remoteSocketFactoryService.js';
import { nodeSocketFactory } from '@vswork/platform/remote/node/nodeSocketFactory.js';
import { ISignService } from '@vswork/platform/sign/common/sign.js';
import { ITunnelProxyInfo } from '@vswork/platform/tunnel/common/tunnelProxy.js';
import { ITunnelConnectFn, TunnelProxy } from '@vswork/platform/tunnel/node/tunnelProxy.js';
import { takeRemoteTunnelStream } from '@vswork/platform/tunnel/node/tunnelStream.js';

import { IExtHostBrowserTunnelProxy } from '../common/extHostBrowserTunnelProxy.js';
import { IExtHostExtensionService } from '../common/extHostExtensionService.js';
import { IExtHostInitDataService } from '../common/extHostInitDataService.js';
import { IExtHostManagedSockets } from '../common/extHostManagedSockets.js';
import { ExtHostManagedSocket } from './extHostTunnelService.js';

/**
 * Node implementation of {@link IExtHostBrowserTunnelProxy}: hosts, in the
 * local extension host, one {@link TunnelProxy} HTTPS server per remote
 * network browsers use. The renderer reference-counts networks and starts and
 * stops their proxies.
 *
 * The proxy uses the window's remote connection. When its endpoint changes,
 * update the address provider and drain the pool to keep the proxy URL and credentials stable.
 */
export class NodeExtHostBrowserTunnelProxy extends Disposable implements IExtHostBrowserTunnelProxy {
    declare readonly _serviceBrand: undefined;

    private readonly _addressProvider = new MutableAddressProvider();
    private _connection: IRemoteConnectionData | null = null;

    private readonly _networkProxies = this._register(new DisposableMap<string, INetworkProxy>());

    constructor(
        @IExtHostInitDataService
        private readonly _initData: IExtHostInitDataService,
        @ISignService private readonly _signService: ISignService,
        @ILogService private readonly _logService: ILogService,
        @IExtHostManagedSockets
        private readonly _managedSockets: IExtHostManagedSockets,
        @IExtHostExtensionService extHostExtensionService: IExtHostExtensionService
    ) {
        super();
        this._setConnection(extHostExtensionService.getRemoteConnectionData());
        this._register(
            extHostExtensionService.onDidChangeRemoteConnectionData(() =>
                this._setConnection(extHostExtensionService.getRemoteConnectionData())
            )
        );
    }

    $acquireNetworkProxy(authority: string): Promise<ITunnelProxyInfo> {
        let entry = this._networkProxies.get(authority);
        if (!entry) {
            if (!authority || authority !== this._initData.remote.authority) {
                throw new Error('Unknown browser network authority');
            }
            const proxy = new TunnelProxy(this._createRemoteConnector(), this._logService);
            const created: INetworkProxy = { proxy, info: proxy.start(), dispose: () => proxy.dispose() };
            created.info.catch((err) => {
                this._logService.error(
                    `[ExtHostBrowserTunnelProxy] Failed to start proxy for network ${authority}:`,
                    err
                );
                // A released proxy was already disposed.
                if (this._networkProxies.get(authority) === created) {
                    this._networkProxies.deleteAndDispose(authority);
                }
            });
            this._networkProxies.set(authority, created);
            entry = created;
        }
        return entry.info;
    }

    $releaseNetworkProxy(authority: string): void {
        this._networkProxies.deleteAndDispose(authority);
    }

    private _setConnection(connection: IRemoteConnectionData | null): void {
        if (!connection) {
            return; // never clear a known endpoint; mirror connection-data semantics
        }
        const changed = !!this._connection && !sameConnection(this._connection, connection);
        this._connection = connection;
        this._addressProvider.setAddress({
            connectTo: connection.connectTo,
            connectionToken: connection.connectionToken
        });
        // The endpoint moved: drain in-flight connections so they reconnect against
        // the new address. The server itself stays up.
        if (changed && this._initData.remote.authority) {
            this._networkProxies.get(this._initData.remote.authority)?.proxy.drainConnectionPool();
        }
    }

    private _createRemoteConnector(): ITunnelConnectFn {
        const options = this._createConnectionOptions();
        return async (host, port) => takeRemoteTunnelStream(await connectRemoteAgentTunnel(options, host, port));
    }

    private _createConnectionOptions(): IConnectionOptions {
        // A socket factory that dials the established connection directly,
        // in-process. Managed connections go through the extension host's managed
        // socket factory; websocket connections dial the host/port directly.
        const managedSockets = this._managedSockets;
        const remoteSocketFactoryService: IRemoteSocketFactoryService = {
            _serviceBrand: undefined,
            async connect(connectTo, path: string, query: string, debugLabel: string): Promise<ISocket> {
                if (connectTo.type === RemoteConnectionType.Managed) {
                    const result = await managedSockets.makeConnection();
                    return ExtHostManagedSocket.connect(result, path, query, debugLabel);
                }
                return nodeSocketFactory.connect(connectTo, path, query, debugLabel);
            },
            register() {
                // This adapter only dials the already-established remote connection (see
                // connect); it is never used to register socket factories.
                throw new Error('BrowserTunnelProxy socket factory does not support register()');
            }
        };

        return {
            commit: this._initData.commit,
            quality: this._initData.quality,
            addressProvider: this._addressProvider,
            remoteSocketFactoryService,
            signService: this._signService,
            logService: this._logService,
            ipcLogger: null
        };
    }
}

/** A running proxy server and its connection info once started. */
interface INetworkProxy extends IDisposable {
    readonly proxy: TunnelProxy;
    readonly info: Promise<ITunnelProxyInfo>;
}

/**
 * A long-lived {@link IAddressProvider} whose address can be updated over time.
 * {@link getAddress} blocks until the first address is available and afterwards
 * always resolves to the latest one, so the kept-alive {@link TunnelProxy} picks
 * up endpoint changes per connection without being restarted.
 */
class MutableAddressProvider implements IAddressProvider {
    private _address: IAddress | null = null;
    private _pending: DeferredPromise<IAddress> | null = null;

    getAddress(): Promise<IAddress> {
        if (this._address) {
            return Promise.resolve(this._address);
        }
        this._pending ??= new DeferredPromise<IAddress>();
        return this._pending.p;
    }

    setAddress(address: IAddress): void {
        this._address = address;
        void this._pending?.complete(address);
        this._pending = null;
    }
}

/**
 * Whether two connection descriptors point at the same endpoint, so the tunnel
 * proxy can ignore redundant connection-data updates (e.g. unrelated token
 * pushes) instead of needlessly draining its connection pool.
 */
function sameConnection(a: IRemoteConnectionData | null, b: IRemoteConnectionData | null): boolean {
    if (a === b) {
        return true;
    }
    if (!a || !b || a.connectionToken !== b.connectionToken) {
        return false;
    }
    const x = a.connectTo;
    const y = b.connectTo;
    if (x.type === RemoteConnectionType.Managed && y.type === RemoteConnectionType.Managed) {
        return x.id === y.id;
    }
    if (x.type === RemoteConnectionType.WebSocket && y.type === RemoteConnectionType.WebSocket) {
        return x.host === y.host && x.port === y.port;
    }
    return false;
}
