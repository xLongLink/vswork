/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isCopilotAgentHostSessionType } from '@vswork/agents/common/agentHostSessionType.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import {
    foreground,
    listActiveSelectionForeground,
    registerColor,
    transparent
} from '@vswork/platform/theme/common/colorRegistry.js';

import { isAgentHostTarget, SessionType } from '../../common/chatSessionsService.js';
import { getChatSessionType } from '../../common/model/chatUri.js';
import type { AgentSessionRefreshReason } from './agentSessionsModel.js';

export const AgentSessionChatContextMenu = new MenuId('AgentSessionChatContext');
export const AgentSessionChatToolbar = new MenuId('AgentSessionChatToolbar');

/** Notifies compatible, already-active Cloud extensions without activating or resolving a task for telemetry. */
export async function markCloudTaskOpen(
    commands: ICommandService,
    resource: URI,
    source: 'automationHistory' | 'sessionsList' | 'other'
): Promise<void> {
    const command = 'github.copilot.chat.cloudSessions.markTaskOpen';
    if (resource.scheme === SessionType.CopilotCloud && CommandsRegistry.getCommand(command)) {
        await commands.executeCommand(command, resource, source);
    }
}

export const AgentSessionProviders = {
    Local: SessionType.Local,
    Background: SessionType.CopilotCLI,
    Cloud: SessionType.CopilotCloud,
    Codex: SessionType.Codex,
    Growth: SessionType.Growth,
    AgentHostCopilot: SessionType.AgentHostCopilot,
    AgentHostClaude: SessionType.AgentHostClaude,
    AgentHostCodex: SessionType.AgentHostCodex
} as const;
export type AgentSessionProviders = (typeof AgentSessionProviders)[keyof typeof AgentSessionProviders];

/**
 * A session target is either a well-known {@link AgentSessionProviders} enum
 * value or a dynamic string for dynamically-registered providers (e.g. remote
 * agent hosts like `remote-{authority}-copilot`).
 * TODO@roblourens HACK
 */
export type AgentSessionTarget = AgentSessionProviders | (string & {});

export function isBuiltInAgentSessionProvider(provider: AgentSessionTarget): boolean {
    return provider === AgentSessionProviders.Local || provider === AgentSessionProviders.Cloud;
}

export function getAgentSessionProvider(sessionResource: URI | string): AgentSessionProviders | undefined {
    const type = URI.isUri(sessionResource) ? getChatSessionType(sessionResource) : sessionResource;
    switch (type) {
        case AgentSessionProviders.Local:
        case AgentSessionProviders.Background:
        case AgentSessionProviders.Cloud:
        case AgentSessionProviders.Codex:
        case AgentSessionProviders.AgentHostCopilot:
        case AgentSessionProviders.AgentHostClaude:
        case AgentSessionProviders.AgentHostCodex:
            return type;
        default:
            return undefined;
    }
}

export function getAgentSessionProviderName(provider: AgentSessionTarget): string {
    switch (provider) {
        case AgentSessionProviders.Local:
            return localize('chat.session.providerLabel.local', 'Local');
        case AgentSessionProviders.Background:
            return localize('chat.session.providerLabel.background', 'Copilot CLI');
        case AgentSessionProviders.Cloud:
            return localize('chat.session.providerLabel.cloud', 'Cloud');
        case AgentSessionProviders.AgentHostClaude:
            return 'Claude';
        case AgentSessionProviders.Codex:
        case AgentSessionProviders.AgentHostCodex:
            return 'Codex';
        case AgentSessionProviders.Growth:
            return 'Growth';
        case AgentSessionProviders.AgentHostCopilot:
            return localize('chat.session.providerLabel.agentHostCopilot', 'Copilot');
        default:
            return provider;
    }
}

export function getAgentSessionProviderIcon(provider: AgentSessionTarget): ThemeIcon {
    if (isCopilotAgentHostSessionType(provider)) {
        return Codicon.copilot;
    }
    switch (provider) {
        case AgentSessionProviders.Local:
            return Codicon.vm;
        case AgentSessionProviders.Background:
            return Codicon.copilot;
        case AgentSessionProviders.Cloud:
            return Codicon.cloud;
        case AgentSessionProviders.Codex:
        case AgentSessionProviders.AgentHostCodex:
            return Codicon.openai;
        case AgentSessionProviders.AgentHostClaude:
            return Codicon.claude;
        case AgentSessionProviders.Growth:
            return Codicon.lightbulb;
        case AgentSessionProviders.AgentHostCopilot:
            return Codicon.copilot;
        default:
            return Codicon.extensions;
    }
}

export function isFirstPartyAgentSessionProvider(provider: AgentSessionTarget): boolean {
    switch (provider) {
        case AgentSessionProviders.Local:
        case AgentSessionProviders.Background:
        case AgentSessionProviders.Cloud:
        case AgentSessionProviders.AgentHostCopilot:
            return true;
        case AgentSessionProviders.AgentHostClaude:
        case AgentSessionProviders.Codex:
        case AgentSessionProviders.AgentHostCodex:
        case AgentSessionProviders.Growth:
            return false;
        default:
            return false;
    }
}

/**
 * Re-exported from `common/chatSessionsService.ts` so existing browser-layer
 * callers keep working without changing imports.
 */
export { isAgentHostTarget };

export function getAgentCanContinueIn(provider: AgentSessionTarget): boolean {
    return provider === AgentSessionProviders.Background || provider === AgentSessionProviders.Cloud;
}

export function getAgentSessionProviderDescription(provider: AgentSessionTarget): string {
    switch (provider) {
        case AgentSessionProviders.Local:
            return localize(
                'chat.session.providerDescription.local',
                "Run tasks within VS Code's long-standing proprietary agent harness. The agent works in VS Code's extension host, iterates via chat, and works interactively to implement changes on your main workspace."
            );
        case AgentSessionProviders.Background:
            return localize(
                'chat.session.providerDescription.background',
                'Delegate tasks to a background agent running locally on your machine. The agent iterates via chat and works asynchronously in a Git worktree to implement changes isolated from your main workspace using the GitHub Copilot CLI.'
            );
        case AgentSessionProviders.Cloud:
            return localize(
                'chat.session.providerDescription.cloud',
                'Delegate tasks to the GitHub Copilot coding agent. The agent iterates via chat and works asynchronously in the cloud to implement changes and pull requests as needed.'
            );
        case AgentSessionProviders.AgentHostClaude:
            return localize(
                'chat.session.providerDescription.claude',
                'Delegate tasks to the Claude Agent SDK using the Claude models included in your GitHub Copilot subscription. The agent iterates via chat and works interactively to implement changes on your main workspace.'
            );
        case AgentSessionProviders.Codex:
            return localize(
                'chat.session.providerDescription.codex',
                'Open a new Codex session using the Codex extension from OpenAI. Codex sessions can be managed from the chat sessions view.'
            );
        case AgentSessionProviders.AgentHostCodex:
            return localize(
                'chat.session.providerDescription.agentHostCodex',
                "Work with OpenAI's Codex agent using your ChatGPT or GitHub Copilot subscription."
            );
        case AgentSessionProviders.Growth:
            return localize('chat.session.providerDescription.growth', 'Learn about Copilot features.');
        case AgentSessionProviders.AgentHostCopilot:
            return localize(
                'chat.session.providerDescription.agentHostCopilot',
                'Run tasks using the Copilot SDK, which is the agent experience shared consistently across GitHub Copilot products. The agent works in the Agent Host, which lets sessions continue in the background, independently of an editor window.'
            );
        default:
            return '';
    }
}

export enum AgentSessionsViewerOrientation {
    Stacked = 1,
    SideBySide
}

export enum AgentSessionsViewerPosition {
    Left = 1,
    Right
}

export interface IAgentSessionsControl {
    readonly element: HTMLElement | undefined;

    refresh(reason?: AgentSessionRefreshReason): void | Promise<void>;
    openFind(): void;

    reveal(sessionResource: URI): boolean;

    clearFocus(): void;
    hasFocusOrSelection(): boolean;

    resetSectionCollapseState(): void;
    collapseAllSections(): void;
}

export const agentSessionReadIndicatorForeground = registerColor(
    'agentSessionReadIndicator.foreground',
    { dark: transparent(foreground, 0.2), light: transparent(foreground, 0.2), hcDark: null, hcLight: null },
    localize('agentSessionReadIndicatorForeground', 'Foreground color for the read indicator in an agent session.')
);

export const agentSessionSelectedBadgeBorder = registerColor(
    'agentSessionSelectedBadge.border',
    {
        dark: transparent(listActiveSelectionForeground, 0.3),
        light: transparent(listActiveSelectionForeground, 0.3),
        hcDark: foreground,
        hcLight: foreground
    },
    localize('agentSessionSelectedBadgeBorder', 'Border color for the badges in selected agent session items.')
);

export const agentSessionSelectedUnfocusedBadgeBorder = registerColor(
    'agentSessionSelectedUnfocusedBadge.border',
    {
        dark: transparent(foreground, 0.3),
        light: transparent(foreground, 0.3),
        hcDark: foreground,
        hcLight: foreground
    },
    localize(
        'agentSessionSelectedUnfocusedBadgeBorder',
        'Border color for the badges in selected agent session items when the view is unfocused.'
    )
);

export const AGENT_SESSION_RENAME_ACTION_ID = 'agentSession.rename';
export const AGENT_SESSION_DELETE_ACTION_ID = 'agentSession.delete';
