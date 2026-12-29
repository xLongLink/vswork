/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/sessionWorkspaceTitle.css';
import { $ } from '@vswork/core/browser/dom.js';
import { IHoverDelegate } from '@vswork/core/browser/ui/hover/hoverDelegate.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { localize } from '@vswork/core/nls.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';

/** What a title bar shows of a session's workspace, as the Agents window's command center shows it. */
export interface ISessionWorkspaceTitle {
    readonly label: string;
    readonly icon: ThemeIcon | undefined;
    /** The resolved CSS color of the workspace icon. */
    readonly color?: string;
    readonly branch: string | undefined;
}

/** The accessible name of {@link renderSessionWorkspaceTitle a session workspace title}. */
export function getSessionWorkspaceTitleAriaLabel(title: ISessionWorkspaceTitle): string {
    return title.branch
        ? localize('sessionWorkspaceTitleWithBranch', '{0}, branch {1}', title.label, title.branch)
        : title.label;
}

/**
 * Renders a session's workspace title into `container`: the workspace icon and name, then the branch with its icon. Each
 * name has a hover with its full text while it is truncated, else `fallbackHover`: a name's hover takes over the hover of
 * the element it is in, so pass that element's hover to keep it. The icons and separator are hidden from screen readers;
 * use {@link getSessionWorkspaceTitleAriaLabel} for the accessible name.
 */
export function renderSessionWorkspaceTitle(
    container: HTMLElement,
    title: ISessionWorkspaceTitle,
    hoverService: IHoverService,
    hoverDelegate: IHoverDelegate,
    fallbackHover?: () => string | undefined
): IDisposable {
    const disposables = new DisposableStore();
    container.classList.add('session-workspace-title');

    const workspaceGroup = $('div.agent-sessions-titlebar-workspace-group');
    if (title.icon) {
        const icon = $(`div.agent-sessions-titlebar-workspace-icon${ThemeIcon.asCSSSelector(title.icon)}`, {
            'aria-hidden': 'true'
        });
        icon.style.color = title.color ?? '';
        workspaceGroup.appendChild(icon);
    }
    const workspaceEl = $('div.agent-sessions-titlebar-workspace');
    workspaceEl.textContent = title.label;
    workspaceGroup.appendChild(workspaceEl);
    container.appendChild(workspaceGroup);
    disposables.add(
        hoverService.setupManagedHover(hoverDelegate, workspaceEl, () =>
            workspaceEl.scrollWidth > workspaceEl.clientWidth ? title.label : fallbackHover?.()
        )
    );

    const branch = title.branch;
    if (branch) {
        const separatorEl = $('span.agent-sessions-titlebar-separator', { 'aria-hidden': 'true' });
        separatorEl.textContent = '·';
        container.appendChild(separatorEl);

        const branchGroup = $('div.agent-sessions-titlebar-branch-group');
        branchGroup.appendChild(
            $(`div.agent-sessions-titlebar-branch-icon${ThemeIcon.asCSSSelector(Codicon.gitBranchCompact)}`, {
                'aria-hidden': 'true'
            })
        );
        const branchEl = $('div.agent-sessions-titlebar-branch');
        branchEl.textContent = branch;
        branchGroup.appendChild(branchEl);
        container.appendChild(branchGroup);
        disposables.add(
            hoverService.setupManagedHover(hoverDelegate, branchEl, () =>
                branchEl.scrollWidth > branchEl.clientWidth ? branch : fallbackHover?.()
            )
        );
    }

    return disposables;
}
