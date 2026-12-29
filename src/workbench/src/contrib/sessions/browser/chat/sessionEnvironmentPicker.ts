/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    IExtensionRemoteAgentHostsService,
    toExtensionRemoteAgentHostEntry
} from '@vswork/agents/common/extensionRemoteAgentHosts.js';
import {
    type RemoteAgentHostConnection,
    RemoteAgentHostConnectionStatus,
    RemoteAgentHostEntryType
} from '@vswork/agents/common/remoteAgentHostService.js';
import * as dom from '@vswork/core/browser/dom.js';
import { IHoverDelegate } from '@vswork/core/browser/ui/hover/hoverDelegate.js';
import { renderIcon } from '@vswork/core/browser/ui/iconLabel/iconLabels.js';
import { IAction } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { compareFileNames } from '@vswork/core/common/comparers.js';
import { escapeMarkdownSyntaxTokens } from '@vswork/core/common/htmlContent.js';
import { Disposable, DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { autorun, IObservable, IReader, observableValue } from '@vswork/core/common/observable.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { IMenuService, MenuItemAction } from '@vswork/platform/actions/common/actions.js';
import {
    ActionListItemKind,
    IActionListItem,
    IActionListOptions
} from '@vswork/platform/actionWidget/browser/actionList.js';
import { IActionWidgetService } from '@vswork/platform/actionWidget/browser/actionWidget.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyExpression, IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';

import { ISessionWorkspace, SESSION_WORKSPACE_GROUP_REMOTE } from '../../../../services/sessions/common/session.js';
import {
    getAgentHostConnectionStatusLabel,
    isAgentHostEnvironmentAvailable,
    isAgentHostProvider,
    isRemoteSessionCreationEnvironment
} from '../../common/agentHostSessionsProvider.js';
import { SessionWorkspacePickerGroupContext } from '../../common/contextkeys.js';
import { LocalDevContainerEnvironmentHost } from '../../common/devContainerAgentHostService.js';
import { ISessionsProvider } from '../../common/sessionsProvider.js';
import { Menus } from '../menus.js';
import { ISessionsProvidersService } from '../sessionsProvidersService.js';
import { registerPickerKeybindingPresentation } from './newChatPickerKeybinding.js';
import { createSessionPickerToolbar } from './sessionPickerToolbar.js';

export interface ISessionCreationEnvironment {
    readonly id: string;
    readonly kind: 'local' | 'cloud' | 'remote' | 'container';
    readonly label: string;
    readonly icon: ThemeIcon;
    readonly providerIds: readonly string[];
    readonly description?: string;
}

export function getSessionCreationEnvironments(providers: readonly ISessionsProvider[]): ISessionCreationEnvironment[] {
    // Container-backed providers are offered as the Dev Container option of their source environment, not as separate environments.
    const visible = providers.filter(
        (provider) =>
            provider.supportsWorkspaceSelection !== false &&
            (!isAgentHostProvider(provider) ||
                (provider.isVisibleInEnvironmentPicker?.get() !== false && !provider.devContainerSourceWorkspace))
    );
    const local = visible.filter((provider) => provider.environment.id === 'local');
    const cloud = visible.filter(
        (provider) =>
            provider.environment.id === 'cloud' && !isAgentHostProvider(provider) && provider.sessionTypes.length > 0
    );
    const environments: ISessionCreationEnvironment[] = [];
    if (local.length) {
        environments.push({
            id: 'local',
            kind: 'local',
            label: localize('environmentPicker.local', 'This Computer'),
            icon: Codicon.deviceDesktop,
            providerIds: local.map((provider) => provider.id)
        });
    }
    if (cloud.length) {
        environments.push({
            id: 'cloud',
            kind: 'cloud',
            label: localize('environmentPicker.cloud', 'Cloud'),
            icon: Codicon.cloud,
            providerIds: cloud.map((provider) => provider.id)
        });
    }
    const remotes: ISessionCreationEnvironment[] = [];
    for (const provider of visible) {
        const environment = getRemoteSessionCreationEnvironment(provider);
        if (environment) {
            remotes.push(environment);
        }
    }
    environments.push(...remotes.sort((a, b) => compareFileNames(a.label, b.label)));
    return environments;
}

/** Labels the environment that runs the selected folder in the Dev Container that the folder configures, unlike standalone Dev Containers. */
export function getFolderDevContainerEnvironmentLabel(): string {
    return localize('environmentPicker.container', 'Dev Container for Folder');
}

/** Describes a remote independently of picker visibility so an existing draft can retain its destination. */
export function getRemoteSessionCreationEnvironment(
    provider: ISessionsProvider,
    containerRequested = false
): ISessionCreationEnvironment | undefined {
    if (!isRemoteSessionCreationEnvironment(provider)) {
        return undefined;
    }
    return {
        id: containerRequested ? `container:${provider.id}` : provider.id,
        kind: containerRequested ? 'container' : 'remote',
        label: containerRequested ? getFolderDevContainerEnvironmentLabel() : provider.label,
        icon: containerRequested ? Codicon.remote : provider.icon,
        providerIds: [provider.id],
        description: getAgentHostConnectionStatusLabel(provider.connectionStatus.get())
    };
}

export function getEnvironmentWorkspaceProvider(
    environment: ISessionCreationEnvironment,
    providers: readonly ISessionsProvider[],
    folderUri: URI,
    resolveMetadata = true
): ISessionsProvider | undefined {
    return resolveEnvironmentWorkspace(environment, providers, folderUri, resolveMetadata)?.provider;
}

export function resolveEnvironmentWorkspace(
    environment: ISessionCreationEnvironment,
    providers: readonly ISessionsProvider[],
    folderUri: URI,
    resolveMetadata = true
): { readonly provider: ISessionsProvider; readonly workspace: ISessionWorkspace } | undefined {
    for (const provider of providers) {
        if (
            !environment.providerIds.includes(provider.id) ||
            provider.supportsWorkspaceSelection === false ||
            (isAgentHostProvider(provider) && !isAgentHostEnvironmentAvailable(provider))
        ) {
            continue;
        }
        const workspace = resolveMetadata
            ? provider.resolveWorkspace(folderUri)
            : provider.resolveWorkspace(folderUri, { resolveMetadata: false });
        if (workspace && (environment.kind !== 'cloud' || provider.getSessionTypes(folderUri).length > 0)) {
            return { provider, workspace };
        }
    }
    return undefined;
}

export function getDefaultSessionCreationEnvironment(
    environments: readonly ISessionCreationEnvironment[],
    folderUri: URI | undefined,
    providerId: string | undefined,
    containerRequested = false,
    selectedProvider?: ISessionsProvider,
    preserveProvider = false
): ISessionCreationEnvironment | undefined {
    const local = environments.find((environment) => environment.kind === 'local');
    if (folderUri?.scheme === Schemas.file && !containerRequested && local && !preserveProvider) {
        return local;
    }
    return (
        environments.find(
            (environment) =>
                (environment.kind === 'container') === containerRequested &&
                environment.providerIds.includes(providerId ?? '')
        ) ??
        (selectedProvider && selectedProvider.id === providerId
            ? getRemoteSessionCreationEnvironment(selectedProvider, containerRequested)
            : undefined) ??
        local
    );
}

/**
 * The environment a draft keeps for the user's pick: as currently listed, or as picked while one of
 * its providers is registered, such as a host hidden from the picker. Once all of them are gone, for
 * example because their host was unregistered, the pick no longer applies; it applies again if a
 * provider of it returns, as when one is recreated.
 */
export function getPickedSessionCreationEnvironment(
    picked: ISessionCreationEnvironment,
    environments: readonly ISessionCreationEnvironment[],
    providers: readonly ISessionsProvider[]
): ISessionCreationEnvironment | undefined {
    return (
        environments.find((environment) => environment.id === picked.id) ??
        (providers.some((provider) => picked.providerIds.includes(provider.id)) ? picked : undefined)
    );
}

interface IEnvironmentPickerItem {
    readonly run: () => Promise<void>;
    readonly checked?: boolean;
}

export const ENVIRONMENT_PICKER_LIST_OPTIONS = {
    className: 'sessions-new-chat-picker-list',
    minWidth: 240,
    hideDefaultKeybindingTooltip: true
} as const satisfies IActionListOptions;

export interface IEnvironmentPickerRenderOptions {
    readonly focusCommand?: {
        readonly id: string;
        readonly when: ContextKeyExpression;
        readonly enabled: IObservable<boolean>;
    };
    readonly hoverDelegate?: IHoverDelegate;
}

export class SessionEnvironmentPicker extends Disposable {
    private readonly _isVisible = observableValue(this, false);
    readonly isVisible: IObservable<boolean> = this._isVisible;
    private _trigger: HTMLElement | undefined;

    constructor(
        private readonly environments: IObservable<readonly ISessionCreationEnvironment[]>,
        private readonly selected: IObservable<ISessionCreationEnvironment | undefined>,
        private readonly select: (environment: ISessionCreationEnvironment) => Promise<void>,
        private readonly getActions: (environment: ISessionCreationEnvironment) => IAction[] = () => [],
        /** A line shown below an environment, such as what switching to it changes for the draft. */
        private readonly getDetail: (environment: ISessionCreationEnvironment) => string | undefined = () => undefined,
        @IActionWidgetService
        private readonly actionWidgetService: IActionWidgetService,
        @IMenuService private readonly menuService: IMenuService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @IHoverService _hoverService: IHoverService,
        @ICommandService private readonly commandService: ICommandService,
        @IContextMenuService
        private readonly contextMenuService: IContextMenuService,
        @IKeybindingService private readonly keybindingService: IKeybindingService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @ISessionsProvidersService
        private readonly sessionsProvidersService: ISessionsProvidersService,
        @IExtensionRemoteAgentHostsService
        private readonly extensionRemoteAgentHostsService: IExtensionRemoteAgentHostsService
    ) {
        super();
    }

    render(
        container: HTMLElement,
        options?: IEnvironmentPickerRenderOptions
    ): IDisposable & { readonly element: HTMLElement } {
        const store = new DisposableStore();
        this._isVisible.set(true, undefined);
        store.add({
            dispose: () => {
                this._isVisible.set(false, undefined);
            }
        });
        const slot = dom.append(container, dom.$('.sessions-chat-picker-slot.sessions-workspace-category-picker-slot'));
        container.prepend(slot);
        const { trigger, action } = createSessionPickerToolbar(
            store,
            slot,
            this.instantiationService,
            options?.focusCommand?.id ?? 'sessions.environmentPicker',
            localize('environmentPicker.chooseEnvironment', 'Choose Environment'),
            () => this.showPicker(),
            options?.hoverDelegate
        );
        this._trigger = trigger;
        trigger.role = 'button';
        trigger.tabIndex = 0;
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        store.add({
            dispose: () => {
                if (trigger.getAttribute('aria-expanded') === 'true') {
                    this.actionWidgetService.hide();
                }
                slot.remove();
                if (this._trigger === trigger) {
                    this._trigger = undefined;
                }
            }
        });
        store.add(
            autorun((reader) => {
                const environment = this.selected.read(reader);
                const status = environment && this._readUnconnectedHostStatus(environment, reader);
                dom.clearNode(trigger);
                const icon = !status
                    ? (environment?.icon ?? Codicon.deviceDesktop)
                    : RemoteAgentHostConnectionStatus.isConnecting(status) ||
                        RemoteAgentHostConnectionStatus.isReconnecting(status)
                      ? ThemeIcon.modify(Codicon.loading, 'spin')
                      : Codicon.debugDisconnect;
                dom.append(trigger, renderIcon(icon));
                const label = dom.append(trigger, dom.$('span.sessions-chat-dropdown-label'));
                label.textContent = environment?.label ?? localize('environmentPicker.choose', 'Environment');
                const accessibleLabel = status
                    ? localize(
                          'environmentPicker.triggerWithStatus',
                          'Environment where the agent runs: {0} ({1})',
                          label.textContent,
                          getAgentHostConnectionStatusLabel(status)
                      )
                    : localize('environmentPicker.trigger', 'Environment where the agent runs: {0}', label.textContent);
                trigger.setAttribute('aria-label', accessibleLabel);
                if (options?.focusCommand) {
                    registerPickerKeybindingPresentation(
                        reader.store,
                        trigger,
                        accessibleLabel,
                        options.focusCommand.id,
                        options.focusCommand.when,
                        options.focusCommand.enabled,
                        this.commandService,
                        this.contextMenuService,
                        action,
                        this.keybindingService
                    );
                } else {
                    action.tooltip = accessibleLabel;
                }
            })
        );
        store.add(
            dom.addDisposableListener(trigger, dom.EventType.KEY_DOWN, (event) => {
                if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
                    dom.EventHelper.stop(event, true);
                    this.showPicker();
                }
            })
        );
        return { element: slot, dispose: () => store.dispose() };
    }

    /** The status of the environment's host while it is not connected, such as a remote that lost its connection. */
    private _readUnconnectedHostStatus(
        environment: ISessionCreationEnvironment,
        reader: IReader
    ): RemoteAgentHostConnectionStatus | undefined {
        // The environments are derived from the providers, so this looks up the host again once it is registered or replaced
        this.environments.read(reader);
        const host = this.sessionsProvidersService.getProvider(environment.providerIds[0]);
        const status = host && isAgentHostProvider(host) ? host.connectionStatus?.read(reader) : undefined;
        return status && !RemoteAgentHostConnectionStatus.isConnected(status) ? status : undefined;
    }

    showPicker(): void {
        const trigger = this._trigger;
        if (!trigger || this.actionWidgetService.isVisible) {
            return;
        }
        const items: IActionListItem<IEnvironmentPickerItem>[] = this.environments
            .get()
            .map((environment) => ({
                kind: ActionListItemKind.Action,
                label: environment.label,
                description: environment.description,
                detail: this.getDetail(environment),
                hover: { content: this.getEnvironmentHover(environment, escapeMarkdownSyntaxTokens) },
                ariaDescription: this.getEnvironmentHover(environment, (text) => text),
                submenuActions: this.getActions(environment),
                group: { title: '', icon: environment.icon },
                item: { run: () => this.select(environment), checked: environment.id === this.selected.get()?.id }
            }));
        const context = this.contextKeyService.createOverlay([
            [SessionWorkspacePickerGroupContext.key, SESSION_WORKSPACE_GROUP_REMOTE]
        ]);
        const actions = this.menuService
            .getMenuActions(Menus.SessionWorkspaceManage, context, { renderShortTitle: true })
            .flatMap(([, actions]) => actions);
        if (actions.length) {
            items.push({ kind: ActionListItemKind.Separator, label: '' });
            for (const action of actions) {
                if (action instanceof MenuItemAction) {
                    const tooltip = action.tooltip;
                    items.push({
                        kind: ActionListItemKind.Action,
                        label: action.label,
                        disabled: !action.enabled,
                        hover: tooltip ? { content: escapeMarkdownSyntaxTokens(tooltip) } : undefined,
                        ariaDescription: tooltip || undefined,
                        group: {
                            title: '',
                            icon: ThemeIcon.isThemeIcon(action.item.icon) ? action.item.icon : undefined
                        },
                        item: {
                            run: async () => {
                                await action.run();
                            }
                        }
                    });
                }
            }
        }
        trigger.setAttribute('aria-expanded', 'true');
        this.actionWidgetService.show(
            'sessionEnvironmentPicker',
            false,
            items,
            {
                onSelect: async (item) => {
                    this.actionWidgetService.hide();
                    await item.run();
                },
                onHide: () => {
                    trigger.setAttribute('aria-expanded', 'false');
                    if (trigger.isConnected) {
                        trigger.focus();
                    }
                }
            },
            trigger,
            undefined,
            [],
            {
                getAriaLabel: (item) =>
                    [item.description, item.detail, item.ariaDescription].reduce<string>(
                        (label, part) =>
                            typeof part === 'string' && part
                                ? localize('environmentPicker.item', '{0}, {1}', label, part)
                                : label,
                        item.label ?? ''
                    ),
                getWidgetAriaLabel: () => localize('environmentPicker.title', 'Environment')
            },
            ENVIRONMENT_PICKER_LIST_OPTIONS
        );
    }

    /** @param escape Escapes host-supplied text, such as names, for where the hover is rendered. */
    private getEnvironmentHover(environment: ISessionCreationEnvironment, escape: (text: string) => string): string {
        switch (environment.kind) {
            case 'local':
                return localize('environmentPicker.localHover', 'Run this session directly on this computer');
            case 'cloud':
                return localize('environmentPicker.cloudHover', 'Run this session in the cloud on GitHub');
            case 'container':
                return localize(
                    'environmentPicker.containerHover',
                    'Run this session in a dev container for the selected folder'
                );
            case 'remote': {
                const label = escape(environment.label);
                const connection = this.getConnection(environment);
                if (connection === 'devContainer') {
                    return localize(
                        'environmentPicker.devContainerHover',
                        'Run this session in a dev container on {0}',
                        escape(this.getDevContainerHostLabel(environment) ?? '')
                    );
                }
                switch (connection?.type) {
                    case RemoteAgentHostEntryType.Extension:
                        return localize(
                            'environmentPicker.extensionHover',
                            'Run this session on {0}, registered by the {1} extension',
                            label,
                            escape(connection.extensionDisplayName)
                        );
                    default:
                        return localize('environmentPicker.remoteHover', 'Run this session on {0}', label);
                }
            }
        }
    }

    private getDevContainerHostLabel(environment: ISessionCreationEnvironment): string | undefined {
        const provider =
            environment.kind === 'remote' && this.sessionsProvidersService.getProvider(environment.providerIds[0]);
        const host = provider && isAgentHostProvider(provider) ? provider.devContainerEnvironmentHost : undefined;
        if (host === LocalDevContainerEnvironmentHost) {
            return localize('environmentPicker.devContainerThisComputer', 'this computer');
        }
        return host;
    }

    private getConnection(
        environment: ISessionCreationEnvironment
    ): 'devContainer' | RemoteAgentHostConnection | undefined {
        const provider =
            environment.kind === 'remote' && this.sessionsProvidersService.getProvider(environment.providerIds[0]);
        if (!provider || !isAgentHostProvider(provider) || !provider.remoteAddress) {
            return undefined;
        }
        if (provider.devContainerEnvironmentHost) {
            return 'devContainer';
        }
        const remoteAddress = provider.remoteAddress;
        const registered = this.extensionRemoteAgentHostsService.hosts
            .get()
            .find((host) => host.address === remoteAddress);
        return registered ? toExtensionRemoteAgentHostEntry(registered).connection : undefined;
    }
}
