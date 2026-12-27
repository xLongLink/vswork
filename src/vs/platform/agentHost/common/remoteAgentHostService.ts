/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';

import { createDecorator } from '../../instantiation/common/instantiation.js';
import { ConfigurationTarget, type IConfigurationService } from '../../configuration/common/configuration.js';
import { StorageScope, type IStorageService } from '../../storage/common/storage.js';
import type { IAgentConnection } from './agentService.js';
import type { UnsupportedProtocolVersionErrorData } from './state/protocol/errors.js';
import { AHP_UNSUPPORTED_PROTOCOL_VERSION, ProtocolError } from './state/sessionProtocol.js';
import { AgentHostTransportFailureReason } from './state/sessionTransport.js';
import { readUnsupportedProtocolVersionErrorMeta } from './state/protocolUpgrade.js';
import { DEFAULT_RECONNECT_POLICY, type IRemoteAgentHostReconnectPolicy } from './reconnectPolicy.js';
import { getGlobalConfigurationValue } from '../../configuration/common/globalConfigurationValue.js';
import type { AgentHostServerType } from './agentHostEndpointRegistry.js';
import type { IDevContainerRepository } from './devContainerSamples.js';
import type { IDevContainerVolumeFolder } from './devContainerEnvironments.js';

import type { PathStyle } from './state/protocol/common/commands.js';

/**
 * Connection status for a remote agent host.
 *
 * Discriminated by `kind`. The `incompatible` variant carries the rejection
 * message returned by the host (typically when its protocol version is not
 * compatible with anything the client offered) so the UI can surface it.
 */
export type RemoteAgentHostConnectionStatus =
	| { readonly kind: 'connected' }
	| { readonly kind: 'connecting' }
	/**
	 * The transport dropped and the protocol client is re-establishing it itself,
	 * preserving session state. Distinct from `connecting` (initial dial) and
	 * `disconnected` (no connection, nothing in flight).
	 */
	| {
		readonly kind: 'reconnecting';
		/** When the next automatic attempt fires, if one is scheduled. Absent while an attempt is in flight. */
		readonly nextAttemptAt?: number;
	}
	| { readonly kind: 'disconnected'; readonly reason: AgentHostTransportFailureReason }
	| {
		readonly kind: 'incompatible';
		/** Human-readable reason from the host (or a synthesised one when the host did not send one). */
		readonly message: string;
		/** Protocol versions the client offered. */
		readonly supportedByClient: readonly string[];
		/** Protocol versions the server reported it can speak, if available. */
		readonly offeredByServer?: readonly string[];
		/**
		 * JSON-RPC method the server has advertised via `_meta` that the
		 * client may invoke to ask the hosting CLI to upgrade the server.
		 * Set only when the server was spawned by a VS Code CLI willing
		 * to receive upgrade signals.
		 */
		readonly vscodeUpgradeMethod?: string;
	};

export namespace RemoteAgentHostConnectionStatus {
	/** Singleton "connected" status. */
	export const connected: RemoteAgentHostConnectionStatus = Object.freeze({ kind: 'connected' });
	/** Singleton "connecting" status. */
	export const connecting: RemoteAgentHostConnectionStatus = Object.freeze({ kind: 'connecting' });
	/** Singleton "reconnecting" status. */
	export const reconnecting: RemoteAgentHostConnectionStatus = Object.freeze({ kind: 'reconnecting' });
	/** Build a reconnecting status carrying its backoff deadline. */
	export function reconnectingUntil(nextAttemptAt: number | undefined): RemoteAgentHostConnectionStatus {
		return nextAttemptAt === undefined
			? reconnecting
			: Object.freeze({ kind: 'reconnecting', nextAttemptAt });
	}
	/** Singleton "disconnected" status. */
	export const disconnected: RemoteAgentHostConnectionStatus = Object.freeze({ kind: 'disconnected', reason: AgentHostTransportFailureReason.Unknown });
	/** Build a disconnected status with a machine-readable reason. */
	export function disconnectedBecause(reason: AgentHostTransportFailureReason): RemoteAgentHostConnectionStatus {
		return reason === AgentHostTransportFailureReason.Unknown
			? disconnected
			: Object.freeze({ kind: 'disconnected', reason });
	}
	/** Build an "incompatible" status from a host-supplied message and the versions involved. */
	export function incompatible(message: string, supportedByClient: readonly string[], offeredByServer?: readonly string[], vscodeUpgradeMethod?: string): RemoteAgentHostConnectionStatus {
		return Object.freeze({ kind: 'incompatible', message, supportedByClient, offeredByServer, vscodeUpgradeMethod });
	}
	/** Whether the connection is fully established and ready for traffic. */
	export function isConnected(status: RemoteAgentHostConnectionStatus | undefined): boolean {
		return status?.kind === 'connected';
	}
	/** Whether the connection is mid-handshake. */
	export function isConnecting(status: RemoteAgentHostConnectionStatus | undefined): boolean {
		return status?.kind === 'connecting';
	}
	/** Whether the protocol client is restoring a dropped transport. */
	export function isReconnecting(status: RemoteAgentHostConnectionStatus | undefined): boolean {
		return status?.kind === 'reconnecting';
	}
	/** Whether the connection is in the plain disconnected state. */
	export function isDisconnected(status: RemoteAgentHostConnectionStatus | undefined): boolean {
		return status?.kind === 'disconnected';
	}
	/** Whether the connection rejected our protocol version. */
	export function isIncompatible(status: RemoteAgentHostConnectionStatus | undefined): status is RemoteAgentHostConnectionStatus & { kind: 'incompatible' } {
		return status?.kind === 'incompatible';
	}
	/** Whether the connection is anything except `connected`. */
	export function isUnavailable(status: RemoteAgentHostConnectionStatus | undefined): boolean {
		return status?.kind !== 'connected';
	}
	/**
	 * If `err` is a protocol-version mismatch reported by an agent host
	 * during the `initialize` handshake, returns an `incompatible` status
	 * carrying the host's message. Returns `undefined` otherwise so callers
	 * can fall back to their existing failure handling.
	 */
	export function fromConnectError(err: unknown, supportedByClient: readonly string[]): RemoteAgentHostConnectionStatus | undefined {
		if (err instanceof ProtocolError && err.code === AHP_UNSUPPORTED_PROTOCOL_VERSION) {
			const data = err.data as Partial<UnsupportedProtocolVersionErrorData> | undefined;
			const offeredByServer = Array.isArray(data?.supportedVersions) ? data.supportedVersions : undefined;
			const vscodeUpgradeMethod = readUnsupportedProtocolVersionErrorMeta(err.data)?.vscodeUpgradeMethod;
			return incompatible(err.message, supportedByClient, offeredByServer, vscodeUpgradeMethod);
		}
		return undefined;
	}
}

/** Configuration key for the list of WebSocket remote agent host addresses. */
export const RemoteAgentHostsSettingId = 'chat.remoteAgentHosts';

/** Configuration key to enable remote agent host connections. */
export const RemoteAgentHostsEnabledSettingId = 'chat.remoteAgentHostsEnabled';

export const enum RemoteAgentHostEntryType {
	WebSocket = 'websocket',
	SSH = 'ssh',
	WSL = 'wsl',
	Tunnel = 'tunnel',
	CloudSandbox = 'cloudSandbox',
	DevContainer = 'devContainer',
	Extension = 'extension',
}

export interface IRemoteAgentHostWebSocketConnection {
	readonly type: RemoteAgentHostEntryType.WebSocket;
	readonly address: string;
}

/**
 * A WebSocket host that a running extension registered. Not persisted: it
 * exists while the extension keeps its registration.
 */
export interface IRemoteAgentHostExtensionConnection {
	readonly type: RemoteAgentHostEntryType.Extension;
	readonly address: string;
	/** Identifier of the extension that registered the host. */
	readonly extensionId: string;
	/** Display name of the extension that registered the host. */
	readonly extensionDisplayName: string;
}

export interface IRemoteAgentHostSSHConnection {
	readonly type: RemoteAgentHostEntryType.SSH;
	/**
	 * The WebSocket address used by the agent host protocol client to
	 * communicate with the remote agent host process. This is typically a
	 * forwarded local port (e.g. `localhost:4321`) established by the SSH
	 * tunnel — it is NOT the SSH hostname itself.
	 */
	readonly address: string;
	/**
	 * SSH config host alias (e.g. `myserver`). When set, the SSH tunnel is
	 * automatically re-established on startup using the user's SSH config.
	 * This takes precedence over {@link hostName} when constructing the
	 * VS Code Remote SSH authority.
	 */
	readonly sshConfigHost?: string;
	/**
	 * The actual SSH hostname or IP address of the remote machine
	 * (e.g. `myserver.example.com`). This is the host that the SSH
	 * client connects to, and is used to construct the VS Code Remote
	 * SSH authority when {@link sshConfigHost} is not available.
	 */
	readonly hostName: string;
	/** SSH username for the remote machine. */
	readonly user?: string;
	/** SSH port on the remote machine (default 22). */
	readonly port?: number;
	/** Server type selected for the most recent SSH connection. */
	readonly serverType?: AgentHostServerType;
	/** Registry instance id selected for the most recent SSH connection. */
	readonly instanceId?: string;
	/** Whether the most recently selected SSH connection was primary. */
	readonly primary?: boolean;
	/** Ownership of the remote agent host selected for the most recent SSH connection. */
	readonly lifecycle?: 'managed' | 'external';
}

export interface IRemoteAgentHostTunnelConnection {
	readonly type: RemoteAgentHostEntryType.Tunnel;
	/** Dev tunnel ID. */
	readonly tunnelId: string;
	/** Dev tunnel cluster region. */
	readonly clusterId: string;
	/**
	 * User-defined display name for this tunnel (derived from tunnel tags).
	 * Used as the tunnel name in the VS Code Remote Tunnels authority
	 * (e.g. `tunnel+<label>`). Falls back to {@link tunnelId} if not set.
	 */
	readonly label?: string;
	/** Auth provider used to connect to this tunnel. */
	readonly authProvider?: 'github' | 'microsoft';
}

export interface IRemoteAgentHostWSLConnection {
	readonly type: RemoteAgentHostEntryType.WSL;
	/** Display address: `wsl:<distro>`. */
	readonly address: string;
	/** WSL distro name (e.g. `Ubuntu-22.04`). */
	readonly distro: string;
}

/**
 * A connection to a Copilot cloud "sandbox" environment (agent integration slug
 * `copilot-developer-cli`), reached over a Mission Control-brokered Azure Web
 * PubSub relay. Not persisted to settings — the connection is established
 * on demand with freshly-minted, short-lived credentials.
 */
export interface IRemoteAgentHostCloudSandboxConnection {
	/** User-local environments use the same MC transport but not sandbox-specific providers. */
	readonly environmentKind?: 'user-local';
	readonly type: RemoteAgentHostEntryType.CloudSandbox;
	/** Synthesized display address: `cloudsandbox:<environmentId>`. */
	readonly address: string;
	/** Stable Mission Control environment identifier (`env_<uuid>`). */
	readonly environmentId: string;
	/** The cloud session/task id this connection is for, when known. */
	readonly sessionId?: string;
}

/**
 * A runtime-only connection to an agent host running inside a Dev Container.
 * The Dev Container integration stages its transport for its connection factory.
 */
export type IRemoteAgentHostDevContainerConnection = {
	readonly type: RemoteAgentHostEntryType.DevContainer;
	/** Stable address for the container connection. */
	readonly address: string;
	/** VS Code SSH, tunnel, or WSL authority of the source host, absent for local containers. */
	readonly hostAuthority?: string;
} & (
		| { readonly hostPath: string; readonly repository?: never; readonly environmentId?: never }
		| { readonly repository: IDevContainerRepository; readonly hostPath?: never; readonly environmentId?: never }
		/** A Dev Container environment, which has no source folder or repository. */
		| {
			readonly environmentId: string;
			/** The volume folder that the Dev Containers extension opens the environment's container by, once known from its workspace. */
			readonly volume?: IDevContainerVolumeFolder;
			/** Whether this computer's Docker engine has the volume, which Dev Containers needs for an environment on a WSL host. */
			readonly volumeOnLocalDockerEngine?: boolean;
			readonly hostPath?: never;
			readonly repository?: never;
		}
	);

export type RemoteAgentHostConnection = IRemoteAgentHostWebSocketConnection | IRemoteAgentHostSSHConnection | IRemoteAgentHostWSLConnection | IRemoteAgentHostTunnelConnection | IRemoteAgentHostCloudSandboxConnection | IRemoteAgentHostDevContainerConnection | IRemoteAgentHostExtensionConnection;

/** A configured remote agent host entry. WebSocket entries are persisted in {@link RemoteAgentHostsSettingId}; SSH entries are persisted in storage. */
export interface IRemoteAgentHostEntry {
	readonly name: string;
	readonly connectionToken?: string;
	readonly connection: RemoteAgentHostConnection;
}

/** Raw shape of persisted remote agent host entries. */
export interface IRawRemoteAgentHostEntry {
	readonly address: string;
	readonly name: string;
	readonly connectionToken?: string;
	readonly sshConfigHost?: string;
	readonly sshHostName?: string;
	readonly sshUser?: string;
	readonly sshPort?: number;
	readonly sshServerType?: AgentHostServerType;
	readonly sshInstanceId?: string;
	readonly sshPrimary?: boolean;
	readonly sshLifecycle?: 'managed' | 'external';
}

/** Storage key for SSH remote agent host entries. */
export const SSH_REMOTE_AGENT_HOSTS_STORAGE_KEY = 'remoteAgentHost.sshConnections';

/** Tests whether a value has the persisted remote agent host entry shape. */
export function isRawRemoteAgentHostEntry(value: unknown): value is IRawRemoteAgentHostEntry {
	if (typeof value !== 'object' || value === null) {
		return false;
	}

	const candidate = value as Partial<Record<keyof IRawRemoteAgentHostEntry, unknown>>;
	return typeof candidate.address === 'string'
		&& typeof candidate.name === 'string'
		&& (candidate.connectionToken === undefined || typeof candidate.connectionToken === 'string')
		&& (candidate.sshConfigHost === undefined || typeof candidate.sshConfigHost === 'string')
		&& (candidate.sshHostName === undefined || typeof candidate.sshHostName === 'string')
		&& (candidate.sshUser === undefined || typeof candidate.sshUser === 'string')
		&& (candidate.sshPort === undefined || typeof candidate.sshPort === 'number')
		&& (candidate.sshServerType === undefined || candidate.sshServerType === 'editor' || candidate.sshServerType === 'standalone')
		&& (candidate.sshInstanceId === undefined || typeof candidate.sshInstanceId === 'string')
		&& (candidate.sshPrimary === undefined || typeof candidate.sshPrimary === 'boolean')
		&& (candidate.sshLifecycle === undefined || candidate.sshLifecycle === 'managed' || candidate.sshLifecycle === 'external');
}

/** Tests whether a persisted entry uses the legacy SSH-in-settings shape. */
export function isLegacySshRawEntry(entry: IRawRemoteAgentHostEntry): boolean {
	return entry.sshConfigHost !== undefined
		|| entry.sshHostName !== undefined
		|| entry.sshUser !== undefined
		|| entry.sshPort !== undefined;
}

/**
 * Static, per-connection-type description of how an entry is addressed,
 * persisted and connected. Collects the behavioural differences between
 * transports into one table so the service does not branch on
 * {@link RemoteAgentHostEntryType} in a dozen places.
 */
interface IRemoteAgentHostEntryTypeConfigBase<TConnection extends RemoteAgentHostConnection> {
	readonly type: TConnection['type'];
	/**
	 * Whether this entry-driven kind is dialed during reconciliation from the factory's entries.
	 * On-demand kinds set this to `false`, but an explicit {@link IRemoteAgentHostService.reconnect} still dials their staged entries.
	 */
	readonly dialedFromEntries: boolean;
	/**
	 * Whether background dialing is controlled by {@link RemoteAgentHostAutoConnectSettingId}.
	 * Defaults to `false`.
	 */
	readonly autoConnectGated?: boolean;
	/** Whether the address is subject to `normalizeRemoteAgentHostAddress`. */
	readonly normalizedAddress: boolean;
	/** Policy for restoring a dropped transport. */
	readonly reconnect: IRemoteAgentHostReconnectPolicy;
	/** Stable identity for the entry. */
	address(connection: TConnection): string;
}

/**
 * An entry type with a durable home. Narrowing a config on
 * `store !== 'runtime'` guarantees both converters are present.
 */
export interface IPersistedEntryTypeConfig<TConnection extends RemoteAgentHostConnection = RemoteAgentHostConnection> extends IRemoteAgentHostEntryTypeConfigBase<TConnection> {
	readonly store: 'settings' | 'storage';
	/** Serialize for persistence. */
	toRaw(entry: IRemoteAgentHostEntry, connection: TConnection): IRawRemoteAgentHostEntry;
	/** Rehydrate from persisted form. */
	fromRaw(raw: IRawRemoteAgentHostEntry): IRemoteAgentHostEntry;
}

/** An entry type that lives only for the lifetime of its connection and is never written to disk. */
interface IRuntimeEntryTypeConfig<TConnection extends RemoteAgentHostConnection = RemoteAgentHostConnection> extends IRemoteAgentHostEntryTypeConfigBase<TConnection> {
	readonly store: 'runtime';
	readonly toRaw?: never;
	readonly fromRaw?: never;
}

export type IRemoteAgentHostEntryTypeConfig<TConnection extends RemoteAgentHostConnection = RemoteAgentHostConnection> =
	IPersistedEntryTypeConfig<TConnection> | IRuntimeEntryTypeConfig<TConnection>;

export const WEBSOCKET_ENTRY_TYPE_CONFIG: IPersistedEntryTypeConfig<IRemoteAgentHostWebSocketConnection> = {
	type: RemoteAgentHostEntryType.WebSocket,
	store: 'settings',
	dialedFromEntries: true,
	autoConnectGated: false,
	normalizedAddress: true,
	reconnect: DEFAULT_RECONNECT_POLICY,
	address: connection => connection.address,
	toRaw: (entry, connection) => ({
		address: connection.address, name: entry.name, connectionToken: entry.connectionToken,
	}),
	fromRaw: raw => ({ name: raw.name, connectionToken: raw.connectionToken, connection: { type: RemoteAgentHostEntryType.WebSocket, address: raw.address } }),
};

export const SSH_ENTRY_TYPE_CONFIG: IPersistedEntryTypeConfig<IRemoteAgentHostSSHConnection> = {
	type: RemoteAgentHostEntryType.SSH,
	store: 'storage',
	dialedFromEntries: true,
	autoConnectGated: true,
	normalizedAddress: true,
	reconnect: DEFAULT_RECONNECT_POLICY,
	address: connection => connection.address,
	toRaw: (entry, connection) => ({
		address: connection.address, name: entry.name, connectionToken: entry.connectionToken,
		sshConfigHost: connection.sshConfigHost, sshHostName: connection.hostName, sshUser: connection.user, sshPort: connection.port,
		sshServerType: connection.serverType, sshInstanceId: connection.instanceId, sshPrimary: connection.primary, sshLifecycle: connection.lifecycle,
	}),
	fromRaw: raw => ({
		name: raw.name, connectionToken: raw.connectionToken,
		connection: {
			type: RemoteAgentHostEntryType.SSH,
			address: raw.address,
			sshConfigHost: raw.sshConfigHost,
			hostName: raw.sshHostName ?? raw.address,
			user: raw.sshUser,
			port: raw.sshPort,
			...(raw.sshServerType ? { serverType: raw.sshServerType } : undefined),
			...(raw.sshInstanceId ? { instanceId: raw.sshInstanceId } : undefined),
			...(raw.sshPrimary !== undefined ? { primary: raw.sshPrimary } : undefined),
			...(raw.sshLifecycle ? { lifecycle: raw.sshLifecycle } : undefined),
		},
	}),
};

/** The resolved configuration target and raw remote agent host entries at that target. */
export interface IRemoteAgentHostSettings {
	readonly target: ConfigurationTarget;
	readonly entries: readonly IRawRemoteAgentHostEntry[];
}

/** Reads raw remote agent host settings from the configuration target that owns them. */
export function readRemoteAgentHostSettings(configurationService: IConfigurationService): IRemoteAgentHostSettings {
	const inspected = configurationService.inspect<IRawRemoteAgentHostEntry[]>(RemoteAgentHostsSettingId);
	const target = inspected.userLocalValue !== undefined
		? ConfigurationTarget.USER_LOCAL
		: inspected.userRemoteValue !== undefined
			? ConfigurationTarget.USER_REMOTE
			: ConfigurationTarget.USER;
	return {
		target,
		entries: target === ConfigurationTarget.USER_LOCAL
			? inspected.userLocalValue ?? []
			: target === ConfigurationTarget.USER_REMOTE
				? inspected.userRemoteValue ?? []
				: inspected.userValue ?? [],
	};
}

/** Reads WebSocket entries from the global configuration or its owning target. */
export function readWebSocketRemoteAgentHostEntries(configurationService: IConfigurationService, targetOnly = false): IRemoteAgentHostEntry[] {
	const entries = targetOnly
		? readRemoteAgentHostSettings(configurationService).entries
		: getGlobalConfigurationValue<IRawRemoteAgentHostEntry[]>(configurationService, RemoteAgentHostsSettingId) ?? [];
	return entries
		.filter(isRawRemoteAgentHostEntry)
		.filter(entry => !isLegacySshRawEntry(entry))
		.map(entry => WEBSOCKET_ENTRY_TYPE_CONFIG.fromRaw(entry));
}

/** Reads SSH entries from their application storage store. */
export function readSSHRemoteAgentHostEntries(storageService: IStorageService): IRemoteAgentHostEntry[] {
	const raw = storageService.get(SSH_REMOTE_AGENT_HOSTS_STORAGE_KEY, StorageScope.APPLICATION);
	if (!raw) {
		return [];
	}
	try {
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed)
			? parsed.filter(isRawRemoteAgentHostEntry).filter(isLegacySshRawEntry).map(entry => SSH_ENTRY_TYPE_CONFIG.fromRaw(entry))
			: [];
	} catch {
		return [];
	}
}

function runtimeEntryTypeConfig<TConnection extends RemoteAgentHostConnection>(type: TConnection['type'], normalizedAddress: boolean, address: (connection: TConnection) => string, reconnect: IRemoteAgentHostReconnectPolicy = DEFAULT_RECONNECT_POLICY): IRuntimeEntryTypeConfig<TConnection> {
	return { type, store: 'runtime', dialedFromEntries: false, normalizedAddress, reconnect, address };
}

const WSL_ENTRY_TYPE_CONFIG: IRemoteAgentHostEntryTypeConfig<IRemoteAgentHostWSLConnection> = {
	...runtimeEntryTypeConfig<IRemoteAgentHostWSLConnection>(RemoteAgentHostEntryType.WSL, true, connection => connection.address),
	dialedFromEntries: true,
	autoConnectGated: true,
};
const TUNNEL_ENTRY_TYPE_CONFIG: IRemoteAgentHostEntryTypeConfig<IRemoteAgentHostTunnelConnection> = {
	...runtimeEntryTypeConfig<IRemoteAgentHostTunnelConnection>(RemoteAgentHostEntryType.Tunnel, false, connection => `tunnel:${connection.tunnelId}`),
	dialedFromEntries: true,
	autoConnectGated: true,
};
const CLOUD_SANDBOX_ENTRY_TYPE_CONFIG = runtimeEntryTypeConfig<IRemoteAgentHostCloudSandboxConnection>(RemoteAgentHostEntryType.CloudSandbox, true, connection => connection.address);
// Relay failures are cheap, but a cold container can make `devcontainer up` rebuild Docker for minutes; retry slower and favor explicit recovery.
const DEV_CONTAINER_RECONNECT_POLICY: IRemoteAgentHostReconnectPolicy = {
	autoRestore: true,
	initialDelayMs: 2000,
	maxDelayMs: 60_000,
	maxAttempts: 3,
};
const DEV_CONTAINER_ENTRY_TYPE_CONFIG = runtimeEntryTypeConfig<IRemoteAgentHostDevContainerConnection>(RemoteAgentHostEntryType.DevContainer, true, connection => connection.address, DEV_CONTAINER_RECONNECT_POLICY);
const EXTENSION_ENTRY_TYPE_CONFIG: IRemoteAgentHostEntryTypeConfig<IRemoteAgentHostExtensionConnection> = {
	...runtimeEntryTypeConfig<IRemoteAgentHostExtensionConnection>(RemoteAgentHostEntryType.Extension, true, connection => connection.address),
	dialedFromEntries: true,
};

const ENTRY_TYPE_CONFIGS: { readonly [K in RemoteAgentHostEntryType]: IRemoteAgentHostEntryTypeConfig<Extract<RemoteAgentHostConnection, { type: K }>> } = {
	[RemoteAgentHostEntryType.WebSocket]: WEBSOCKET_ENTRY_TYPE_CONFIG,
	[RemoteAgentHostEntryType.SSH]: SSH_ENTRY_TYPE_CONFIG,
	[RemoteAgentHostEntryType.WSL]: WSL_ENTRY_TYPE_CONFIG,
	[RemoteAgentHostEntryType.Tunnel]: TUNNEL_ENTRY_TYPE_CONFIG,
	[RemoteAgentHostEntryType.CloudSandbox]: CLOUD_SANDBOX_ENTRY_TYPE_CONFIG,
	[RemoteAgentHostEntryType.DevContainer]: DEV_CONTAINER_ENTRY_TYPE_CONFIG,
	[RemoteAgentHostEntryType.Extension]: EXTENSION_ENTRY_TYPE_CONFIG,
};

/** Gets the static persistence and connection policy for an entry type. */
export function getEntryTypeConfig(type: RemoteAgentHostEntryType): IRemoteAgentHostEntryTypeConfig {
	return ENTRY_TYPE_CONFIGS[type] as IRemoteAgentHostEntryTypeConfig;
}

export function getEntryAddress(entry: IRemoteAgentHostEntry): string {
	return getEntryTypeConfig(entry.connection.type).address(entry.connection);
}

/** Parses a raw WebSocket remote agent host setting value, skipping malformed and legacy SSH entries. */
export function parseWebSocketRemoteAgentHostEntries(raw: unknown): IRemoteAgentHostEntry[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	return raw
		.filter(isRawRemoteAgentHostEntry)
		.filter(entry => !isLegacySshRawEntry(entry))
		.map(entry => WEBSOCKET_ENTRY_TYPE_CONFIG.fromRaw(entry));
}

export const IRemoteAgentHostService = createDecorator<IRemoteAgentHostService>('remoteAgentHostService');

/**
 * Owns factory-built remote agent host connections, including handshake, status,
 * retry, and disposal. Each connection is identified by address and exposed as an {@link IAgentConnection}.
 */
export interface IRemoteAgentHostService {
	readonly _serviceBrand: undefined;

	/** Fires when remote connections change; client-local renames only fire {@link onDidChangeDisplayName}. */
	readonly onDidChangeConnections: Event<void>;

	/** Gets the client-local display-name override, or undefined to use the configured or discovered name. */
	getDisplayNameOverride(address: string): string | undefined;

	/**
	 * Known remote addresses with metadata. This is a status catalog, not a
	 * liveness list: an entry is retained after a failed dial so its
	 * {@link IRemoteAgentHostConnectionInfo.status} — and its disconnect reason —
	 * stay observable. Callers asking "is this host usable?" must test `status`
	 * (see `RemoteAgentHostConnectionStatus.isConnected`) rather than presence.
	 */
	readonly connections: readonly IRemoteAgentHostConnectionInfo[];

	/** All remote agent host entries exposed by registered factories, regardless of connection status. */
	readonly configuredEntries: readonly IRemoteAgentHostEntry[];

	/** Fires when the configured entries change, independently of connection attempts. */
	readonly onDidChangeConfiguredEntries: Event<void>;

	/**
	 * Get a per-connection {@link IAgentConnection} for subscribing to
	 * state, dispatching actions, creating sessions, etc.
	 *
	 * Returns `undefined` if no active connection exists for the address.
	 */
	getConnection(address: string): IAgentConnection | undefined;

	/**
	 * Get a per-connection {@link IAgentConnection} by its sanitized
	 * connection authority (as produced by `agentHostAuthority`), rather than
	 * its raw address. Useful for callers that only have the authority
	 * component of a remote session URI scheme (`remote-<authority>-<provider>`).
	 *
	 * Returns `undefined` if no active connection matches the authority.
	 */
	getConnectionByAuthority(authority: string): IAgentConnection | undefined;

	/**
	 * Forcefully reconnect to a configured remote host.
	 * Tears down any existing connection and starts a fresh connect attempt
	 * with reset backoff.
	 */
	reconnect(address: string, userInitiated?: boolean): void;

	/**
	 * Look up the {@link IRemoteAgentHostEntry} for a given address.
	 * Entries are supplied by registered connection factories.
	 */
	getEntryByAddress(address: string): IRemoteAgentHostEntry | undefined;
}

/** Metadata about a single remote connection. */
export interface IRemoteAgentHostConnectionInfo {
	readonly address: string;
	readonly name: string;
	/** Identifier of the backing protocol client, when one exists. */
	readonly clientId?: string;
	readonly defaultDirectory?: string;
	readonly status: RemoteAgentHostConnectionStatus;
	/** Last user-visible failure; automatic retries retain it until they fail or succeed. */
	readonly lastConnectionError?: string;
	/** Last path style advertised by this host. */
	readonly pathStyle?: PathStyle;
}

export class NullRemoteAgentHostService implements IRemoteAgentHostService {
	declare readonly _serviceBrand: undefined;
	readonly onDidChangeConnections = Event.None;
	readonly connections: readonly IRemoteAgentHostConnectionInfo[] = [];
	readonly configuredEntries: readonly IRemoteAgentHostEntry[] = [];
	readonly onDidChangeConfiguredEntries = Event.None;
	getDisplayNameOverride(): string | undefined { return undefined; }
	getConnection(): IAgentConnection | undefined { return undefined; }
	getConnectionByAuthority(): IAgentConnection | undefined { return undefined; }
	reconnect(_address: string, _userInitiated?: boolean): void { }
	getEntryByAddress(): IRemoteAgentHostEntry | undefined { return undefined; }
}
