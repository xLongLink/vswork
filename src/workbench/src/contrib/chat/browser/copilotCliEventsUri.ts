/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseRemoteAgentHostSessionTypeAuthority } from '@vswork/agents/common/agentHostSessionType.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';

// Scheme conventions for `copilotcli` chat sessions:
// - Local AH:  `agent-host-copilotcli:/<id>`         (LOCAL_RESOURCE_SCHEME_PREFIX + provider)
// - Remote AH: `remote-<auth>-copilotcli:/<id>`      (remoteAgentHostSessionTypeId, agent.provider = 'copilotcli')
// - EH CLI ext: `copilotcli:/<id>`                   (extension's own session type)
// The copilot agent reports its provider id as `copilotcli` on every host, so
// the local, remote and EH schemes all carry the `copilotcli` token.
const COPILOT_CLI_PROVIDER = 'copilotcli';
export const COPILOT_CLI_LOCAL_AH_SCHEME = `agent-host-${COPILOT_CLI_PROVIDER}`;
export const COPILOT_CLI_EH_SCHEME = COPILOT_CLI_PROVIDER;
/** Agent-host provider id for Copilot CLI, used to build backend (AHP channel) session URIs. */
export const COPILOT_CLI_AGENT_PROVIDER = COPILOT_CLI_PROVIDER;

/**
 * Builds the local `events.jsonl` URI under `<COPILOT_HOME>/session-state/<rawId>/`.
 *
 * Used for both the local Agent Host Copilot CLI provider and the
 * extension-host Copilot CLI provider, which share the same on-disk layout
 * and the same chat session URI shape (`copilotcli:/<rawId>`).
 */
export function buildLocalEventsUri(copilotHome: URI, rawSessionId: string): URI {
    return joinPath(copilotHome, 'session-state', rawSessionId, 'events.jsonl');
}

/**
 * Parses the connection authority out of a remote AH chat session scheme
 * of the form `remote-<authority>-copilotcli`. Returns `undefined` for
 * any other scheme, including the local `copilotcli` scheme.
 */
export function parseRemoteAuthorityFromScheme(scheme: string): string | undefined {
    return parseRemoteAgentHostSessionTypeAuthority(scheme, COPILOT_CLI_PROVIDER);
}

/**
 * Extracts the raw Copilot CLI session id from a chat session resource.
 */
export function getCopilotCliSessionRawId(sessionResource: URI | undefined): string | undefined {
    if (!sessionResource) {
        return undefined;
    }
    if (
        sessionResource.scheme !== COPILOT_CLI_LOCAL_AH_SCHEME &&
        sessionResource.scheme !== COPILOT_CLI_EH_SCHEME &&
        !parseRemoteAuthorityFromScheme(sessionResource.scheme)
    ) {
        return undefined;
    }
    return getRawSessionId(sessionResource);
}

/**
 * Lists each Copilot CLI session that has both a legacy extension-host row and a
 * local agent-host row once.
 *
 * The agent-host row wins once the session has been adopted. While it is still
 * un-opened (`isUnopenedTwin`), the legacy row wins instead: the extension host
 * still owns the conversation, so its row tracks a run in progress and its
 * archive state, and opening it probes adoption with a fallback to the legacy
 * session. With no legacy row (its provider retired), the agent-host row stays.
 *
 * Only `copilotcli:` rows are ever matched against `agent-host-copilotcli:` rows.
 * A remote agent-host session (`remote-<authority>-copilotcli:`) shares the
 * Copilot CLI session type and can carry the same raw id as a local one, but is
 * a different session and must never be deduped against it.
 */
export function dedupeMigratedCopilotCliSessions<T>(
    items: readonly T[],
    resourceOf: (item: T) => URI,
    isUnopenedTwin: (item: T) => boolean = () => false
): T[] {
    let legacyRawIds: Set<string> | undefined;
    for (const item of items) {
        const resource = resourceOf(item);
        if (resource.scheme === COPILOT_CLI_EH_SCHEME) {
            const rawId = getCopilotCliSessionRawId(resource);
            if (rawId) {
                (legacyRawIds ??= new Set<string>()).add(rawId);
            }
        }
    }
    if (!legacyRawIds) {
        return items.slice();
    }
    const migratedRawIds = new Set<string>();
    const supersededTwins = new Set<T>();
    for (const item of items) {
        const resource = resourceOf(item);
        if (resource.scheme !== COPILOT_CLI_LOCAL_AH_SCHEME) {
            continue;
        }
        const rawId = getCopilotCliSessionRawId(resource);
        if (!rawId || !legacyRawIds.has(rawId)) {
            continue;
        }
        if (isUnopenedTwin(item)) {
            supersededTwins.add(item);
        } else {
            migratedRawIds.add(rawId);
        }
    }
    return items.filter((item) => {
        if (supersededTwins.has(item)) {
            return false;
        }
        const resource = resourceOf(item);
        if (resource.scheme !== COPILOT_CLI_EH_SCHEME) {
            return true;
        }
        const rawId = getCopilotCliSessionRawId(resource);
        return !rawId || !migratedRawIds.has(rawId);
    });
}

/**
 * The local agent-host resource a legacy extension-host Copilot CLI session
 * would migrate to, or `undefined` when `resource` is not such a session.
 * Synchronous by design: open paths must not pay a round-trip for the
 * overwhelmingly common case of a session that is not legacy.
 */
export function migratedCopilotCliResource(resource: URI | undefined): URI | undefined {
    if (resource?.scheme !== COPILOT_CLI_EH_SCHEME) {
        return undefined;
    }
    const rawId = getCopilotCliSessionRawId(resource);
    return rawId ? URI.from({ scheme: COPILOT_CLI_LOCAL_AH_SCHEME, path: `/${rawId}` }) : undefined;
}

/**
 * The legacy extension-host resource a local agent-host Copilot CLI session
 * was migrated from, or `undefined` when `resource` is not such a session.
 * The inverse of {@link migratedCopilotCliResource}; never maps a remote
 * agent-host session, which is a different session, or a peer chat (a URI
 * fragment), which never existed in the legacy session.
 */
export function legacyCopilotCliResource(resource: URI | undefined): URI | undefined {
    if (resource?.scheme !== COPILOT_CLI_LOCAL_AH_SCHEME || resource.fragment || resource.query) {
        return undefined;
    }
    const rawId = getCopilotCliSessionRawId(resource);
    return rawId ? URI.from({ scheme: COPILOT_CLI_EH_SCHEME, path: `/${rawId}` }) : undefined;
}

function getRawSessionId(sessionResource: URI): string | undefined {
    const rawId = sessionResource.path.startsWith('/') ? sessionResource.path.substring(1) : sessionResource.path;
    return rawId || undefined;
}
