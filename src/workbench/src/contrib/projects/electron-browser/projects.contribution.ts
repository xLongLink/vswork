import './projects.css';
import { sshAuthorityString } from '@vswork/agents/common/remoteAgentHostAuthority.js';
import { $, append, getActiveDocument } from '@vswork/core/browser/dom.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { hash } from '@vswork/core/common/hash.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isMacintosh } from '@vswork/core/common/platform.js';
import { basenameOrAuthority, dirname, extUriBiasedIgnorePathCase } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import {
    isEmptyWorkspaceIdentifier,
    isSingleFolderWorkspaceIdentifier
} from '@vswork/platform/workspace/common/workspace.js';
import { isRecentFolder, IWorkspacesService } from '@vswork/platform/workspaces/common/workspaces.js';

import { TitleBarLeadingActionsGroup } from '../../../browser/parts/titlebar/titlebarActions.js';
import { IsAuxiliaryWindowContext } from '../../../common/contextkeys.js';
import { IWorkbenchLayoutService } from '../../../services/layout/browser/layoutService.js';

registerAction2(
    class extends Action2 {
        private leaveProjects: (() => void) | undefined;

        constructor() {
            super({
                id: 'workbench.action.showProjects',
                title: localize2('projects', 'Switch Project'),
                icon: Codicon.vscodeInsiders,
                f1: true,
                precondition: IsAuxiliaryWindowContext.toNegated(),
                keybinding: isMacintosh
                    ? undefined
                    : {
                          weight: KeybindingWeight.WorkbenchContrib,
                          primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyP
                      },
                menu: { id: MenuId.TitleBar, group: TitleBarLeadingActionsGroup, order: 0 }
            });
        }

        override async run(accessor: ServicesAccessor): Promise<void> {
            if (this.leaveProjects) {
                this.leaveProjects();
                return;
            }
            const native = accessor.get(INativeHostService);
            const workspaces = accessor.get(IWorkspacesService);
            const dialogs = accessor.get(IFileDialogService);
            const input = accessor.get(IQuickInputService);
            const layout = accessor.get(IWorkbenchLayoutService);
            const container = layout.mainContainer;
            const [windows, recent] = await Promise.all([
                native.getWindows({ includeAuxiliaryWindows: false, currentWindowProjects: true }),
                workspaces.getRecentlyOpened()
            ]);
            if (this.leaveProjects) {
                return;
            }
            const empty = windows.some(
                (window) => window.id === native.windowId && isEmptyWorkspaceIdentifier(window.workspace)
            );
            const key = (uri: URI) => extUriBiasedIgnorePathCase.getComparisonKey(uri);
            const projects = new Map<string, { uri: URI; remoteAuthority?: string; id?: number; dirty?: boolean }>();
            for (const entry of recent.workspaces) {
                if (isRecentFolder(entry)) {
                    projects.set(key(entry.folderUri), {
                        uri: entry.folderUri,
                        remoteAuthority: entry.remoteAuthority
                    });
                }
            }
            for (const window of windows) {
                if (isSingleFolderWorkspaceIdentifier(window.workspace)) {
                    const uri = URI.revive(window.workspace.uri);
                    projects.set(key(uri), { uri, id: window.id, dirty: window.dirty });
                }
            }

            const previousFocus = getActiveDocument().activeElement;
            const view = append(container, $('main.project-switcher'));
            view.setAttribute('aria-label', localize('projectsLabel', 'Projects'));
            const position = () => {
                view.style.top = `${layout.mainContainerOffset.top}px`;
            };
            position();
            const resize = layout.onDidLayoutMainContainer(position);
            const leave = (this.leaveProjects = () => {
                this.leaveProjects = undefined;
                resize.dispose();
                view.remove();
                if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
                    previousFocus.focus();
                }
            });
            const grid = append(view, $('.project-grid'));
            const open = (folderUri: URI, remoteAuthority?: string) =>
                native.openWindow([{ folderUri }], {
                    openAsProject: !empty,
                    forceNewWindow: !empty,
                    forceReuseWindow: empty,
                    remoteAuthority: remoteAuthority ?? null
                });
            const tile = (name: string, action: () => Promise<void>, icon?: string) => {
                const item = append(grid, $('.project-item'));
                const button = append(item, $('button.project-tile'));
                const image = append(button, $('.project-icon'));
                if (icon) {
                    image.classList.add('codicon', `codicon-${icon}`);
                } else {
                    image.textContent = Array.from(name)[0]?.toUpperCase();
                }
                append(button, $('.project-name')).textContent = name;
                button.onclick = () => {
                    leave();
                    action().catch(onUnexpectedError);
                };
                return button;
            };

            const names = new Set<string>();
            const duplicates = new Set<string>();
            for (const { uri } of projects.values()) {
                const name = basenameOrAuthority(uri);
                if (names.has(name)) {
                    duplicates.add(name);
                }
                names.add(name);
            }
            const colors = ['blue', 'green', 'orange', 'purple', 'yellow', 'red'];
            for (const { uri, id, remoteAuthority, dirty } of projects.values()) {
                const name = basenameOrAuthority(uri);
                const button = tile(name, () =>
                    id === undefined ? open(uri, remoteAuthority) : native.focusWindow({ targetWindowId: id })
                );
                button.title = uri.scheme === Schemas.file ? uri.fsPath : uri.toString(true);
                const color = colors[Math.abs(hash(key(uri))) % colors.length];
                button.style.setProperty('--project-color', `var(--vscode-charts-${color})`);
                button.classList.toggle('active', id === native.windowId);
                button.classList.toggle('running', id !== undefined);
                button.setAttribute('aria-current', String(id === native.windowId));
                button.setAttribute('aria-description', button.title);
                if (dirty) {
                    append(button, $('.project-dirty')).title = localize('dirty', 'Unsaved changes');
                }
                const authority = remoteAuthority || uri.authority;
                if (authority || duplicates.has(name)) {
                    append(button, $('.project-host')).textContent = authority || basenameOrAuthority(dirname(uri));
                }
                const close = append(button.parentElement!, $('button.project-close.codicon.codicon-close'));
                close.title =
                    id === undefined
                        ? localize('remove', 'Remove {0} from Recent Projects', name)
                        : localize('close', 'Close {0}', name);
                close.setAttribute('aria-label', close.title);
                close.onclick = () => {
                    leave();
                    (id === undefined ? workspaces.removeRecentlyOpened([uri]) : native.closeProject(id)).catch(
                        onUnexpectedError
                    );
                };
            }
            if (windows.length > 1) {
                for (const window of windows) {
                    if (!isSingleFolderWorkspaceIdentifier(window.workspace)) {
                        const button = tile(
                            window.title,
                            () => native.focusWindow({ targetWindowId: window.id }),
                            'window'
                        );
                        button.classList.add('running');
                        button.classList.toggle('active', window.id === native.windowId);
                    }
                }
            }
            tile(
                localize('open', 'Open Folder'),
                async () => {
                    const folders = await dialogs.showOpenDialog({
                        canSelectFolders: true,
                        canSelectFiles: false,
                        canSelectMany: false,
                        availableFileSystems: [Schemas.file]
                    });
                    if (folders?.length) {
                        await open(folders[0]);
                    }
                },
                'add'
            );
            tile(
                localize('ssh', 'Remote SSH'),
                async () => {
                    const host = (
                        await input.input({
                            prompt: localize('host', 'SSH host or user@host'),
                            validateInput: (value) =>
                                Promise.resolve(
                                    /^(?:[^\s@/]+@)?[^\s@/]+$/.test(value.trim())
                                        ? undefined
                                        : localize('invalidHost', 'Enter a host or SSH config alias')
                                )
                        })
                    )?.trim();
                    if (!host) {
                        return;
                    }
                    const path = await input.input({
                        prompt: localize('path', 'Absolute folder path on {0}', host),
                        validateInput: (value) =>
                            Promise.resolve(
                                value.startsWith('/') ? undefined : localize('absolute', 'Enter an absolute path')
                            )
                    });
                    if (path) {
                        const [first, second] = host.split('@');
                        const authority = `ssh-remote+${sshAuthorityString({ hostName: second ?? first, user: second ? first : undefined })}`;
                        await open(URI.from({ scheme: Schemas.vscodeRemote, authority, path }), authority);
                    }
                },
                'remote'
            );
            const selected =
                grid.querySelector<HTMLElement>('.active') ?? grid.querySelector<HTMLElement>('.project-tile');
            selected?.focus();
            view.onkeydown = (event) => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    leave();
                    return;
                }
                if (event.key.startsWith('Arrow')) {
                    const tiles = Array.from(grid.querySelectorAll<HTMLElement>('.project-tile'));
                    const current = tiles.indexOf(getActiveDocument().activeElement as HTMLElement);
                    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
                    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
                    if (offset && current >= 0) {
                        event.preventDefault();
                        tiles[current + offset]?.focus();
                    }
                }
            };
        }
    }
);
