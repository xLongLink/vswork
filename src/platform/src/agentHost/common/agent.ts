/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { URI } from '@vswork/core/common/uri.js';

import type { IAgentHostCredentialSource } from './agentHostCredentials.js';
import type { AuthenticateTarget } from './state/protocol/commands.js';
import {
    type AgentSelection,
    type AnnotationsSummary,
    type Changeset,
    ChangesSummary,
    type ChatInteractivity,
    type ChatOrigin,
    type ConfigSchema,
    type ModelSelection,
    ProtectedResourceMetadata,
    type SessionActiveClient,
    type SessionOrigin
} from './state/protocol/state.js';
import { type Message, type PolicyState, type SessionMeta, SessionStatus, type Turn } from './state/sessionState.js';

// ---- IPC data types (serializable across MessagePort) -----------------------

export interface IAgentChatMetadata {
    readonly chat: URI;
    readonly startTime: number;
    readonly modifiedTime: number;
    readonly project?: IAgentSessionProjectInfo;
    readonly summary?: string;
    /** Provider model that should be selected when this chat is restored. */
    readonly model?: ModelSelection;
    /** Activity bits plus the session-scoped {@link SessionStatus.IsRead} / {@link SessionStatus.IsArchived} flags. */
    readonly status?: SessionStatus;
    /** Human-readable description of what the session is currently doing. */
    readonly activity?: string;
    /** All working directories available to the session (index 0 = primary). */
    readonly workingDirectories?: readonly URI[];
    /**
     * Aggregate counts (additions / deletions / files) for this session's
     * changes. Single-folder sessions derive this from the branch changeset;
     * multi-folder sessions aggregate it across all folders. Mirrors
     * `SessionSummary.changes`.
     */
    readonly changes?: ChangesSummary;
    /**
     * Catalogue of changesets the agent can produce for this chat or session. These are
     * lightweight summary entries without per-file detail; clients subscribe
     * to a specific expanded changeset URI for the full file list. Chat metadata
     * carries chat-owned entries while session metadata carries session-wide entries.
     */
    readonly changesets?: readonly Changeset[];
    /**
     * Side-channel metadata mirroring {@link SessionState._meta}, propagated
     * to clients via per-session state subscriptions and the root-channel
     * session summary (the host treats the session-state and session-summary
     * `_meta` as the same bag). Producers SHOULD use namespaced keys; consumers
     * MUST ignore unknown keys. Use the typed accessors in `sessionState.ts`
     * (e.g. `readSessionGitState`, `readSessionGitHubState`) for well-known
     * slots.
     */
    readonly _meta?: SessionMeta;
}

/** Chat import options. */
export interface IAgentImportChatOptions {
    /**
     * Import the chat even though another process holds it. In-use records are
     * best effort: one left behind by a process that exited abnormally would
     * otherwise block the chat for good.
     */
    readonly takeOver?: boolean;
    /**
     * The host already had the chat loaded, so the provider's copy may predate
     * turns another client ran since. Reload the chat from storage when that
     * may be the case.
     */
    readonly reloadIfStale?: boolean;
}

/** Lightweight ordered chat metadata for session-list presentation. */
export interface IAgentSessionChatMetadata {
    readonly chat: URI;
    readonly summary?: string;
    readonly kind: 'default' | 'peer';
    readonly origin?: ChatOrigin;
    readonly interactivity?: ChatInteractivity;
    /** The chat's own agent when it differs from its session's; absence means the session's agent. */
    readonly provider?: string;
    readonly archived?: boolean;
    /** Exact chat read state when known; absence means the provider did not supply it. */
    readonly isRead?: boolean;
    readonly changes?: ChangesSummary;
    /**
     * The chat's live status from the session catalog, including activity bits.
     * Absence means the host did not supply it. Clients must not persist the
     * activity bits, which are only valid while connected.
     */
    readonly status?: SessionStatus;
    /** Last known modification time of the chat (ms since epoch); client-cache only. */
    readonly modifiedTime?: number;
    /** Last known host-side working directories of the chat (protocol URI strings); client-cache only. */
    readonly workingDirectories?: readonly string[];
}

export interface IAgentSessionMetadata extends Omit<IAgentChatMetadata, 'chat'> {
    readonly session: URI;
    readonly annotations?: AnnotationsSummary;
    /** Host-advertised agent identity; older cached metadata may omit it. */
    readonly provider?: string;
    readonly origin?: SessionOrigin;
    readonly chats?: readonly IAgentSessionChatMetadata[];
}

export interface IAgentSessionProjectInfo {
    readonly uri: URI;
    readonly displayName: string;
}

export type AgentProvider = string;

export interface IAgentPluginUninstallRequest {
    readonly name: string;
    readonly marketplace: string;
    readonly directSourceId?: string;
}

/** Provider-owned persisted installation, not a session-effective or client-provided plugin. */
export interface IAgentPluginInstallation extends IAgentPluginUninstallRequest {
    /** Persisted user/global activation reported by the owning runtime. */
    readonly enabled?: boolean;
    /** Effective activation in the exact live chat; absent before that chat is initialized. */
    readonly effectiveEnabled?: boolean;
    /** Explicit repository override; null inherits global state, absent means unavailable. */
    readonly repositoryEnabled?: boolean | null;
    readonly managedDesiredEnabled?: boolean;
    /** Set when the signed-in account's GitHub Team assigns this plugin. Provenance only: the user's own enablement choices still apply. Absent when the runtime doesn't report it. */
    readonly team?: boolean;
    /** Installed content, including disabled plugins. Never forward this as an additional plugin. */
    readonly resource?: URI;
    /** Host-owned installed-content revision; activation-only changes preserve it. */
    readonly contentRevision?: string;
    readonly version?: string;
    readonly description?: string;
    readonly verifiedSource?: { readonly repository: string; readonly revision: string };
    readonly iconUrl?: string;
}

export type AgentExtensionMode = 'disabled' | 'load_only' | 'load_and_augment' | 'unknown';
export type AgentExtensionSource = 'user' | 'project' | 'plugin';
/**
 * `dormant` is enabled and settled like `running`: the runtime advertises the
 * extension's declared tools and canvases and starts the extension on first use.
 */
export type AgentExtensionStatus = 'running' | 'dormant' | 'disabled' | 'failed' | 'starting' | 'unknown';

/** Whether an extension is enabled and settled, so its advertised tools and canvases are authoritative even before it starts. */
export function isAgentExtensionEnabledAndSettled(status: AgentExtensionStatus): boolean {
    return status === 'running' || status === 'dormant';
}

/** One executable extension discovered from the provider's persisted or session-effective inventory. */
export interface IAgentExtensionInfo {
    readonly id: string;
    readonly name: string;
    readonly resource?: URI;
    readonly source: AgentExtensionSource;
    /** Persisted enabled entries use `unknown`; only a live session can report `running`, `dormant`, `failed`, or `starting`. */
    readonly status: AgentExtensionStatus;
    readonly pluginName?: string;
}

/** Host-scoped extension inventory and the provider's effective loading mode. */
export interface IAgentExtensionInventory {
    readonly mode: AgentExtensionMode;
    readonly extensions: readonly IAgentExtensionInfo[];
}

/** The choices a user can make about a Copilot extension that needs consent before it loads. */
export const enum AgentExtensionConsentOption {
    /** Allows the extension for the rest of the chat's runtime sessions. */
    Allow = 'allow-once',
    AlwaysAllow = 'allow-extension-always',
    NotNow = 'not-now',
    Never = 'deny-extension-always'
}

/**
 * A Copilot extension that waits for the user's consent before it loads: to start, or to read sensitive
 * environment variables. Carries names only, never values.
 */
export interface IAgentExtensionConsentRequest {
    /** Identifies this request until it is answered. */
    readonly id: string;
    /** What is asked. `capabilities` comes only from hosts that ask about privileged capabilities instead of the start itself. */
    readonly kind: 'environment' | 'launch' | 'capabilities';
    /** Source-qualified extension identifier, such as `user:my-canvas`. */
    readonly extensionName: string;
    /** Short extension name for display. */
    readonly displayName: string;
    /** The requested environment variable names or capabilities; empty for `launch`. */
    readonly items: readonly string[];
    /** Whether the decision can be remembered for all sessions ({@link AgentExtensionConsentOption.AlwaysAllow} and {@link AgentExtensionConsentOption.Never}). */
    readonly persistable: boolean;
}

/** Continues a canvas open that returned {@link AgentCanvasOpenResult} `consentRequired`, or retries one that was denied. */
export type AgentCanvasOpenAnswer =
    | { readonly kind: 'consent'; readonly consentId: string; readonly optionId: AgentExtensionConsentOption }
    | { readonly kind: 'retry' };

/**
 * Why a canvas did not open, when the runtime said why:
 * - `dismissed`: the canvas was closed while it opened or was restored, which needs no notice;
 * - `reloaded`: its extensions were reloaded or reconfigured while its extension started, so opening it again can succeed;
 * - `mismatchedDeclaration`: its extension registered the canvas differently from the declaration it started from, so the runtime withdrew the canvas;
 * - `startFailed`: its extension did not start;
 * - `unavailable`: the canvas or its extension is no longer available, for example because the extension was disabled or failed earlier.
 */
export type AgentCanvasOpenFailure = 'dismissed' | 'reloaded' | 'mismatchedDeclaration' | 'startFailed' | 'unavailable';

/**
 * The outcome of opening a canvas. `consentRequired` leaves the open pending until it is answered;
 * `consentDenied` means the extension was not allowed to load, and `retryable` whether asking again can help.
 * `keptForSession` means the runtime keeps the decline for the rest of the session, so only a new session asks again.
 * `failed` is an open the runtime declined for a known {@link AgentCanvasOpenFailure reason}; other failures throw.
 */
export type AgentCanvasOpenResult =
    | { readonly kind: 'opened' }
    | { readonly kind: 'consentRequired'; readonly consent: IAgentExtensionConsentRequest }
    | {
          readonly kind: 'consentDenied';
          readonly consent: IAgentExtensionConsentRequest;
          readonly retryable: boolean;
          readonly keptForSession?: boolean;
      }
    | { readonly kind: 'failed'; readonly failure: AgentCanvasOpenFailure };

export interface IAgentCustomizationInstallationCatalogue {
    readonly resourceId?: string;
    readonly itemUrl?: string;
    readonly displayName: string;
    readonly description?: string;
    readonly publisher?: string;
    readonly version?: string;
    readonly source: string;
}

export type IAgentCustomizationInstallation = {
    readonly installationId: string;
    readonly mediaType: string;
    readonly catalogue?: IAgentCustomizationInstallationCatalogue;
    readonly state: 'installed' | 'missing' | 'error';
    readonly errorMessage?: string;
} & (
    | { readonly kind: 'skill'; readonly name: string; readonly targetUri?: URI }
    | { readonly kind: 'mcp'; readonly serverName: string }
);

export interface IAgentCustomizationInstallationRequest {
    readonly mediaType: string;
    readonly identifier: string;
    readonly displayName: string;
    readonly description: string;
    readonly version?: string;
    readonly itemUrl?: string;
    readonly selectionId?: string;
    readonly catalogIdentity?: string;
    readonly installation:
        | { readonly kind: 'skill' }
        | {
              readonly kind: 'mcp';
              readonly source?: {
                  readonly kind: 'url';
                  readonly mediaType: 'application/mcp-server+json';
                  readonly url: string;
              };
          }
        | { readonly kind: 'plugin' }
        | { readonly kind: 'configuredPlugin'; readonly name: string; readonly marketplace: string };
}

export interface IAgentCustomizationMarketplaceSearchRequest {
    readonly query: string;
    /** Retrieves an ordered saved feed instead of searching. */
    readonly feedId?: string;
    readonly mediaType?: string;
    readonly limit: number;
    readonly cursor?: string;
}

export interface IAgentCustomizationMarketplaceSearchItem {
    readonly selectionId: string;
    readonly identifier?: string;
    readonly catalogIdentity?: string;
    readonly iconUrl?: string;
    readonly categories?: readonly string[];
    readonly compatibilityTags?: readonly string[];
    readonly kind: 'skill' | 'mcp' | 'plugin';
    readonly displayName: string;
    readonly description?: string;
    readonly publisher?: string;
    readonly pluginName?: string;
    readonly marketplace?: string;
    readonly marketplaceSource?: string;
    readonly itemUrl?: string;
    readonly version?: string;
    readonly repository?: string;
    readonly path?: string;
    readonly connectorIds?: readonly string[];
    readonly installCount?: number;
    readonly installable: boolean;
    readonly unavailableMessage?: string;
}

export type IAgentCustomizationMarketplaceSearchResult =
    | {
          readonly kind: 'page';
          readonly items: readonly IAgentCustomizationMarketplaceSearchItem[];
          readonly nextCursor?: string;
      }
    | { readonly kind: 'unavailable'; readonly reason: 'session' | 'unsupported' | 'authentication' };

export type IAgentCustomizationInstallationReview =
    | {
          readonly operationId: string;
          readonly action: 'install' | 'uninstall';
          readonly kind: 'skill';
          readonly displayName: string;
          readonly description?: string;
          readonly source: string;
          readonly target: string;
          readonly fileCount: number;
          readonly totalBytes: number;
          readonly filesModified?: boolean;
      }
    | {
          readonly operationId: string;
          readonly action: 'install' | 'uninstall';
          readonly kind: 'mcp';
          readonly displayName: string;
          readonly serverName: string;
          readonly target: string;
          readonly endpoint?: string;
          readonly command?: string;
          readonly args?: readonly string[];
          readonly env?: Readonly<Record<string, string>>;
          readonly configurationFields: readonly string[];
          readonly restoresPreviousConfiguration?: boolean;
          readonly preservesSharedAuthentication?: boolean;
      }
    | {
          readonly operationId: string;
          readonly action: 'install';
          readonly kind: 'plugin';
          readonly displayName: string;
          readonly description?: string;
          readonly version?: string;
          readonly source: string;
          readonly target: string;
          readonly fileCount: number;
          readonly totalBytes: number;
          readonly installsDisabled: boolean;
          readonly mcpServerCount: number;
      };

export type IAgentCustomizationInstallationApplyResult =
    | { readonly kind: 'receipt'; readonly installationId: string }
    | {
          readonly kind: 'plugin';
          readonly name: string;
          readonly repository: string;
          readonly ref: string;
          readonly path: string;
      };

/** Where a configured MCP value is applied: remote headers and URL variables, or a local package's environment and arguments. */
export type AgentCustomizationInstallationValueCategory =
    'header' | 'url-variable' | 'environment-variable' | 'runtime-argument' | 'package-argument';

/** One non-secret value a transport choice needs. All text fields are untrusted plain text. */
export interface IAgentCustomizationInstallationValuePrompt {
    readonly key: string;
    readonly category: AgentCustomizationInstallationValueCategory;
    readonly valueType: 'string' | 'number' | 'boolean' | 'path' | 'enum';
    readonly required: boolean;
    readonly isRepeated: boolean;
    /** Present means a default exists. */
    readonly defaultValue?: string;
    readonly title?: string;
    readonly description?: string;
    /** Non-empty for enum values only. */
    readonly enumValues?: readonly string[];
}

/** One secret a transport choice needs, referenced by its exact plan placeholder. */
export interface IAgentCustomizationInstallationSecretPrompt {
    readonly key: string;
    readonly placeholder: string;
    readonly title?: string;
}

/** One transport choice a configuration request offers. */
export interface IAgentCustomizationInstallationChoice {
    readonly choiceId: string;
    readonly transport: string;
    /** The plan's endpoint summary, which may already include substituted defaults. Not a template. */
    readonly endpointSummary?: string;
    /** For a local package, the command it runs, with values still to be supplied shown as `${input:…}` placeholders. */
    readonly command?: string;
    /** For a local package, the environment it runs with, in the same form as {@link command}. */
    readonly env?: Readonly<Record<string, string>>;
    /** Names of the configuration fields this choice would set, without their values. */
    readonly configurationFields: readonly string[];
    readonly values: readonly IAgentCustomizationInstallationValuePrompt[];
    readonly secrets: readonly IAgentCustomizationInstallationSecretPrompt[];
}

/** Identifies an owned installation record. The ownership token is only returned to its creating client. */
export interface IAgentCustomizationInstallationHandle {
    readonly hostGeneration: string;
    readonly ownershipToken: string;
}

/** A prepared review bound to its creating client. */
export interface IAgentCustomizationInstallationOwnedReview extends IAgentCustomizationInstallationHandle {
    readonly kind: 'review';
    readonly review: IAgentCustomizationInstallationReview;
}

/**
 * The host needs a transport choice, values and secrets before it can install.
 * The client collects them, shows the user what will be configured, and only
 * then sends them once with the apply request.
 */
export interface IAgentCustomizationInstallationConfigurationRequest extends IAgentCustomizationInstallationHandle {
    readonly kind: 'configuration';
    readonly operationId: string;
    readonly displayName: string;
    readonly serverName: string;
    /** The configuration destination. */
    readonly target: string;
    readonly recommendedChoiceId?: string;
    readonly choices: readonly IAgentCustomizationInstallationChoice[];
}

export type IAgentCustomizationInstallationPreparation =
    IAgentCustomizationInstallationOwnedReview | IAgentCustomizationInstallationConfigurationRequest;

/** The user's answers to a configuration request. The only DTO that carries submitted values or secrets. */
export interface IAgentCustomizationInstallationAnswers {
    readonly choiceId: string;
    /** One entry per `(category, key)`, except values declared `isRepeated`, which may have several, in order. */
    readonly inputs: readonly {
        readonly key: string;
        readonly category: AgentCustomizationInstallationValueCategory;
        readonly value: string;
    }[];
    /** One entry per exact plan placeholder. */
    readonly secrets: readonly { readonly placeholder: string; readonly value: string }[];
}

/**
 * Applies an exact owned operation once, after the user confirmed. Answers are
 * required for a configuration request and refused for a review.
 */
export interface IAgentCustomizationInstallationApplyRequest extends IAgentCustomizationInstallationHandle {
    readonly operationId: string;
    readonly answers?: IAgentCustomizationInstallationAnswers;
}

export interface IAgentPluginInstallRequest {
    readonly source: string;
}

/** What retrying did for one plugin that the organization's managed settings require. */
export interface IAgentManagedPluginRetryEntry {
    /** Plugin spec in `plugin@marketplace` form. */
    readonly spec: string;
    readonly status: 'installed' | 'updated' | 'already_present' | 'failed' | 'deferred' | 'not_required';
    /** Why the plugin was not prepared; present for `failed` and `deferred`. */
    readonly error?: string;
}

export interface IAgentPluginMarketplace {
    readonly name: string;
    readonly source: string;
    readonly isDefault: boolean;
    readonly managed: boolean;
    readonly available: boolean;
    /** Set when the signed-in account's GitHub Team provides this marketplace. Absent when the runtime doesn't report it. */
    readonly team?: boolean;
    /**
     * Whether installed plugins from this marketplace auto-update. Absent when unknown or owned elsewhere (built-in
     * marketplaces unless policy turns auto-update off, and Team marketplaces).
     */
    readonly autoUpdate?: boolean;
    /** Set when the admin determines `autoUpdate` through managed settings, so the user can't change it. */
    readonly autoUpdateManaged?: boolean;
}

export interface IAgentPluginUpdateResult {
    readonly name: string;
    readonly marketplace: string;
    readonly success: boolean;
    readonly previousVersion?: string;
    readonly newVersion?: string;
    readonly changed?: boolean;
    readonly warnings?: readonly string[];
    readonly error?: string;
}

export interface IAgentPluginMarketplaceItem {
    readonly name: string;
    readonly description?: string;
    /** The enabled state the organization's managed settings require for this plugin. `false` means it can't be installed or enabled. */
    readonly managedDesiredEnabled?: boolean;
    /** A soft assignment from the organization's managed settings, such as `defaultEnabled`. */
    readonly assignment?: IAgentPluginAssignment;
}

/** A soft assignment of a plugin by the organization's managed settings. */
export interface IAgentPluginAssignment {
    /** The assignment, such as `defaultEnabled`. Other values may be added. */
    readonly state: string;
    /** The administrator's explanation. */
    readonly reason?: string;
}

export interface IAgentPluginMarketplaceRemoveResult {
    readonly removed: boolean;
    readonly dependentPlugins?: readonly string[];
}

export interface IAgentPluginMarketplaceRefreshResult {
    readonly name: string;
    readonly success: boolean;
    readonly error?: string;
}

/** Well-known agent provider id for the Claude agent-host backend. */
export const CLAUDE_AGENT_PROVIDER_ID = 'claude' as const;

/** Well-known agent provider id for the Codex agent-host backend. */
export const CODEX_AGENT_PROVIDER_ID = 'codex' as const;

/** Well-known agent provider id for the Copilot CLI agent-host backend. */
export const COPILOT_CLI_AGENT_PROVIDER_ID = 'copilotcli' as const;

// ---- Auth types (RFC 9728 / RFC 6750 inspired) -----------------------------

/**
 * Parameters for the `authenticate` command.
 * Analogous to sending `Authorization: Bearer <token>` (RFC 6750 section 2.1).
 */
export interface AuthenticateParams {
    /**
     * The `resource` identifier from the server's
     * {@link IAuthorizationProtectedResourceMetadata} that this token targets.
     */
    readonly resource: string;
    /**
     * Scopes that were used to acquire the token. Omitted for legacy clients
     * that can only identify tokens by protected resource.
     */
    readonly scopes?: readonly string[];

    /** The bearer token value (RFC 6750). */
    readonly token: string;
    /** The access token's remaining lifetime in seconds, when known. */
    readonly expiresIn?: number;
    /** The single consumer this token is for; when absent, tokens match by resource and scopes. */
    readonly target?: AuthenticateTarget;
    /** Unverified client-local account selection, stable across token renewals. */
    readonly accountId?: string;
    /** The OpenID Connect ID Token issued with `token`. Its claims are unverified, and it is never a bearer credential. */
    readonly idToken?: string;
    /** Optional client metadata. Hosts must remain usable when it is absent. */
    readonly _meta?: Record<string, unknown>;
}

/** Request for a previously accepted bearer token. */
export interface IAgentHostAuthTokenRequest {
    readonly session?: string;
    /** Protected resource identifier from {@link ProtectedResourceMetadata.resource}. */
    readonly resource: string;
    /** Required token scopes, when the caller needs a scope-specific token. */
    readonly scopes?: readonly string[];
}

/**
 * Result of the `authenticate` command.
 */
export interface AuthenticateResult {
    /** Whether the token was accepted. */
    readonly authenticated: boolean;
}

/**
 * Canonical {@link ProtectedResourceMetadata} for the GitHub Copilot
 * resource. Shared between every agent provider that consumes a GitHub
 * Copilot bearer token (e.g. Copilot CLI, Claude) so they advertise an
 * identical resource identifier to the auth flow — clients dispatch by
 * `resource`, and divergent metadata would silently route the same
 * token down separate code paths.
 */
export const GITHUB_COPILOT_PROTECTED_RESOURCE: ProtectedResourceMetadata = {
    resource: 'https://api.github.com',
    resource_name: 'GitHub Copilot',
    authorization_servers: ['https://github.com/login/oauth'],
    scopes_supported: ['read:user', 'user:email'],
    required: true
};

/**
 * Canonical {@link ProtectedResourceMetadata} for GitHub repository write
 * operations (e.g. creating a pull request). Distinct from
 * {@link GITHUB_COPILOT_PROTECTED_RESOURCE} so that the broader `repo`
 * scope is only requested when a session actually needs it (e.g. when a
 * changeset operation handler throws `AHP_AUTH_REQUIRED` with this
 * resource), rather than at session create for every agent.
 *
 * `required: false` reflects that the resource is only needed on demand —
 * agents do not have to advertise it eagerly. The workbench-side auth
 * contributor resolves it lazily in response to operation invocations.
 */
export const GITHUB_REPO_PROTECTED_RESOURCE: ProtectedResourceMetadata = {
    resource: 'https://api.github.com/repos',
    resource_name: 'GitHub Repository',
    authorization_servers: ['https://github.com/login/oauth'],
    scopes_supported: ['repo'],
    required: false
};

/**
 * Pure decision: does this set of advertised protected resources require the
 * user to be signed in to GitHub Copilot right now?
 *
 * Returns `true` iff the agent advertises the canonical GitHub Copilot
 * protected resource ({@link GITHUB_COPILOT_PROTECTED_RESOURCE}) with
 * `required !== false`. Provider-agnostic by design: an agent that drops the
 * resource entirely (e.g. Claude in native mode) or advertises it with
 * `required: false` (e.g. Codex on OpenAI) does not require a GitHub sign-in.
 *
 * An absent `required` field is treated the same as `true` (see
 * {@link ProtectedResourceMetadata.required}).
 */
export function protectedResourcesRequireGitHubCopilotSignIn(resources: readonly ProtectedResourceMetadata[]): boolean {
    return resources.some(
        (resource) => resource.resource === GITHUB_COPILOT_PROTECTED_RESOURCE.resource && resource.required !== false
    );
}

export type IAgentSessionSyncWorkspace =
    { readonly kind: 'folder' | 'workspace'; readonly uri: URI } | { readonly kind: 'workspaceless' };

export interface IAgentCreateSessionConfig {
    readonly credentials?: IAgentHostCredentialSource;
    readonly provider?: AgentProvider;
    readonly model?: ModelSelection;
    readonly _meta?: Record<string, unknown>;
    /**
     * Initial custom agent selection for the new session. Omit to start with
     * no custom agent selected (provider default behavior).
     */
    readonly agent?: AgentSelection;
    readonly session?: URI;
    /**
     * The working directories the session's agent is granted tool access to,
     * ordered so that index 0 is the intended process root (the "primary").
     *
     * Distinct values:
     * - `undefined` — no directories requested (workspace-less inference applies);
     * - `[]` — explicitly no directories;
     * - `[dir, …]` — the ordered set (index 0 = primary/process root).
     *
     * A client MUST NOT supply more than one entry unless the agent advertises
     * the `multipleWorkingDirectories` capability (not advertised yet). During
     * the compatibility phase callers supply exactly one directory (`[dir]`).
     */
    readonly workingDirectories?: readonly URI[];
    readonly config?: Record<string, unknown>;
    /** Settings scope for local session sync; sent over the desktop management channel only. */
    readonly sessionSyncWorkspace?: IAgentSessionSyncWorkspace;
    /**
     * Eagerly claim the active client role for the new session. When provided,
     * the server initializes the session with this client as the active
     * client, equivalent to dispatching a `session/activeClientSet`
     * action immediately after creation. The `clientId` MUST match the
     * connection's own `clientId`.
     */
    readonly activeClient?: SessionActiveClient;
    /**
     * Import an existing (e.g. local) conversation into a brand-new session as
     * real, editable turns. The provider translates {@link turns} into a
     * Copilot event log seeded on disk and resumes the session so the turns are
     * reconstituted as genuine backend events (editable / forkable / truncatable).
     *
     * The service layer assigns fresh UUID turn ids before handing the turns to
     * the provider so the seeded event ids and the seeded protocol turns stay
     * aligned. Mutually exclusive with {@link fork}.
     */
    readonly importConversation?: {
        readonly turns: readonly Turn[];
        readonly model?: ModelSelection;
        readonly title?: string;
    };
    /**
     * MCP-style opt-in progress token from the client's `createSession`. When
     * set, the service reports any long-running session bring-up work — chiefly
     * the lazy first-use SDK download — as `progress` notifications carrying
     * this token, so the client can correlate them to this call.
     */
    readonly progressToken?: string;
}

/** Fully resolved options for creating one chat. */
export interface IAgentCreateChatOptions {
    /** `null` means a desktop session without a known owning workspace; don't export it. */
    readonly sessionSyncWorkspace?: IAgentSessionSyncWorkspace | null;
    /** Whether the owning session is transient and should skip durable-only provider work. */
    readonly isEphemeral?: boolean;
    /**
     * Whether the owning chat surface is scoped to editing a single file (editor
     * inline chat). Blanket shell auto-approvals must not apply to such a
     * session, because a shell command can write anywhere the sandbox allows and
     * carries no destination the permission layer can check against the scope.
     */
    readonly hasScopedEditSurface?: boolean;
    /**
     * Whether the owning chat surface is an inline chat (editor or terminal), where
     * latency matters more than routing depth, so Copilot Fusion runs at its fast tier.
     */
    readonly isInlineChatSurface?: boolean;
    /**
     * Authoritative initial title supplied to host creation. When present, it
     * takes precedence over a generated fork placeholder; explicit provenance
     * determines whether automatic title replacement is allowed.
     */
    readonly title?: string;
    /** Optional model override; defaults to the session's model. */
    readonly model?: ModelSelection;
    /** Optional custom agent selection. */
    readonly agent?: AgentSelection;
    /** Complete ordered working-directory set resolved by Agent Host. */
    readonly workingDirectories?: readonly URI[];
    /** Project metadata resolved by Agent Host. */
    readonly project?: IAgentSessionProjectInfo;
    /** Provider-specific configuration resolved by Agent Host. */
    readonly config?: Record<string, unknown>;
    /** Active client to seed before the first turn. */
    readonly activeClient?: SessionActiveClient;
    /** Defer creating the provider SDK backing until the chat's first send. */
    readonly deferBacking?: boolean;
    /** Existing conversation turns to import into this chat. */
    readonly importConversation?: IAgentCreateSessionConfig['importConversation'];
    /**
     * Fork an existing chat into this new chat. The new chat starts
     * pre-populated with the source chat's turns up to and including
     * {@link IAgentCreateChatForkSource.turnId}, and its backing chat
     * is forked from the source so it can continue independently.
     */
    readonly fork?: IAgentCreateChatForkSource;
}

/**
 * Host-facing chat creation options. Providers receive the resolved
 * {@link IAgentCreateChatOptions} and never receive side-chat provenance.
 */
export interface IAgentCreateChatRequestOptions extends IAgentCreateChatOptions {
    /**
     * Host-owned first user message submitted after creating the chat. This is
     * intentionally excluded from {@link IAgentCreateChatOptions}: providers
     * create the chat before the host processes this message through the normal
     * client-aware send path.
     */
    readonly initialMessage?: Message;
    /**
     * Create this new chat as a side chat branching from a turn in an existing
     * chat (via `/btw`). The host resolves this into {@link fork} before calling
     * the provider, while retaining the side-chat provenance itself.
     */
    readonly sideChat?: IAgentCreateChatSideChatSource;
    /**
     * The agent requested for the new chat (`CreateChatParams.provider`). The
     * host resolves and validates it and creates the chat in that agent;
     * absent means the source chat's agent for a fork or side chat, else the
     * session's. Never passed to providers.
     */
    readonly provider?: AgentProvider;
    /**
     * Host-owned workspace requested for a new peer chat. The host prepares it
     * (adding the folder to the session, creating a worktree or a scratch
     * folder) and resolves it into {@link workingDirectories}; providers never
     * receive it. Exclusive with {@link workingDirectories}, {@link fork} and
     * {@link sideChat}.
     */
    readonly workspace?: IAgentCreateChatWorkspace;
}

/** The workspace a client asks for when it creates a peer chat (VS Code `_meta`, validated). */
export type IAgentCreateChatWorkspace =
    | { readonly kind: 'folder'; readonly folder: URI; readonly isolation: 'folder' }
    | {
          readonly kind: 'folder';
          readonly folder: URI;
          readonly isolation: 'worktree';
          readonly baseBranch: string | undefined;
          readonly prompt: string;
      }
    | { readonly kind: 'scratch' };

/** Identifies the exact source chat and turn to fork from. */
export interface IAgentCreateChatForkSource {
    readonly source: URI;
    /** Turn ID in the source chat; content up to and including this turn is copied. */
    readonly turnId: string;
    /**
     * Allows a fork to start without waiting for the source chat's queue.
     * Side chats branch from potentially active source turns and use this to
     * avoid blocking their own creation behind that turn.
     */
    readonly independentQueue?: boolean;
    /** Zero-based source turn index, when the provider needs it for import/fork mapping. */
    readonly turnIndex?: number;
    /**
     * Maps old source turn IDs to fresh turn IDs for the forked chat. Populated
     * by the agent service so the agent can remap per-turn data (e.g. SDK event
     * ID mappings) in the forked chat's database.
     */
    readonly turnIdMapping?: ReadonlyMap<string, string>;
}

/** Immutable selected-text snapshot captured when a side chat is created. */
export interface IAgentCreateChatSideChatSelection {
    readonly text: string;
    /** Optional provenance for the response part that contained {@link text}. */
    readonly responsePartId?: string;
}

/** Identifies a source chat and turn a side chat (`/btw`) branches from. */
export interface IAgentCreateChatSideChatSource {
    readonly source: URI;
    /** Turn ID in the source chat the side chat records as its provenance. */
    readonly turnId: string;
    /** Optional selected-text snapshot captured from the source chat transcript. */
    readonly selection?: IAgentCreateChatSideChatSelection;
    /** Defaults to true; false retains provenance without forking or injecting source conversation context. */
    readonly includeSourceContext?: boolean;
}

export interface IAgentResolveChatConfigParams {
    readonly provider?: AgentProvider;
    readonly workingDirectory?: URI;
    readonly config?: Record<string, unknown>;
}

export interface IAgentChatConfigCompletionsParams extends IAgentResolveChatConfigParams {
    readonly property: string;
    readonly query?: string;
}

export type IAgentResolveSessionConfigParams = IAgentResolveChatConfigParams;
export type IAgentSessionConfigCompletionsParams = IAgentChatConfigCompletionsParams;

/** Serializable model information from the agent host. */
export interface IAgentModelInfo {
    readonly provider: AgentProvider;
    readonly id: string;
    readonly name: string;
    readonly maxContextWindow?: number;
    readonly maxOutputTokens?: number;
    readonly maxPromptTokens?: number;
    readonly supportsVision: boolean;
    readonly configSchema?: ConfigSchema;
    readonly policyState?: PolicyState;
    /** The registered model source this model comes from, as its `ModelSource.id`. */
    readonly modelSourceId?: string;
    readonly _meta?: Record<string, unknown>;
}

// ---- Session URI helpers ----------------------------------------------------

export const AgentSession = {
    /**
     * Creates a session URI from a provider name and raw session ID.
     * The URI scheme is the provider name (e.g., `copilot:/<rawId>`).
     */
    uri(provider: AgentProvider, rawSessionId: string): URI {
        return URI.from({ scheme: provider, path: `/${rawSessionId}` });
    },

    /**
     * Extracts the raw session ID from a session URI (the path without leading slash).
     * Accepts both a URI object and a URI string.
     */
    id(session: URI | string): string {
        const parsed = typeof session === 'string' ? URI.parse(session) : session;
        return parsed.path.substring(1);
    },

    /**
     * Legacy provider-scheme fallback; standard sessions require explicit provider metadata.
     */
    provider(session: URI | string): AgentProvider | undefined {
        const parsed = typeof session === 'string' ? URI.parse(session) : session;
        return parsed.scheme === 'ahp-session' ? undefined : parsed.scheme || undefined;
    },

    /**
     * Whether a session URI has the shape {@link uri} mints: no authority, query or fragment.
     * Session storage is keyed by {@link id} alone, so any other shape must not be resolved to it.
     */
    isCanonical(session: URI): boolean {
        return !session.authority && !session.query && !session.fragment;
    }
};

// ---- Agent provider interface -----------------------------------------------

/**
 * A notification originating from an MCP server, routed back to the AHP
 * client through the `mcp://` side channel. `channel` is the channel
 * URI advertised on the owning
 * {@link McpServerCustomization.channel | McpServerCustomization}; the
 * client uses it to fan the notification out to the appropriate App.
 * `method` and `params` follow the underlying MCP notification spec
 * (e.g. `notifications/tools/list_changed`).
 */
export interface IMcpNotification {
    readonly channel: string;
    readonly method: string;
    readonly params?: Record<string, unknown>;
}
