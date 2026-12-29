/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize2 } from '@vswork/core/nls.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { IActionViewItemService } from '@vswork/platform/actions/browser/actionViewItemService.js';
import { Action2 } from '@vswork/platform/actions/common/actions.js';
import { AGENT_HOST_SCHEME, fromAgentHostUri } from '@vswork/platform/agentHost/common/agentHostUri.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IsAuxiliaryWindowContext, LayoutModeContext } from '@vswork/workbench/common/contextkeys.js';
import { IWorkbenchContribution } from '@vswork/workbench/common/contributions.js';
import { resolveRemoteFolderUri } from '@vswork/workbench/contrib/sessions/browser/openInVSCodeUtils.js';
import { resolveSessionCommandTarget } from '@vswork/workbench/contrib/sessions/browser/sessionCommandTarget.js';
import {
    IsPhoneLayoutContext,
    SessionsWelcomeVisibleContext
} from '@vswork/workbench/contrib/sessions/common/contextkeys.js';
import { logSessionsInteraction } from '@vswork/workbench/contrib/sessions/common/sessionsTelemetry.js';
import { IChat, ISession } from '@vswork/workbench/services/sessions/common/session.js';

import { AgentsWindowMenus } from '../agentsWindowMenus.js';
import { OpenInVSCodeTitleBarWidget } from '../widget/openInVSCodeWidget.js';

export class OpenInVSCodeAction extends Action2 {
    static readonly ID = 'sessions.openInVSCode';

    constructor() {
        super({
            id: OpenInVSCodeAction.ID,
            title: localize2('openInVSCode', 'Open in Editor'),
            icon: Codicon.vscodeInsiders,
            precondition: ContextKeyExpr.and(
                ContextKeyExpr.or(IsAuxiliaryWindowContext.toNegated(), LayoutModeContext),
                SessionsWelcomeVisibleContext.toNegated()
            ),
            menu: [
                {
                    id: AgentsWindowMenus.TitleBarCenterRight,
                    group: 'navigation',
                    order: 7,
                    when: ContextKeyExpr.and(
                        ContextKeyExpr.or(IsAuxiliaryWindowContext.toNegated(), LayoutModeContext),
                        SessionsWelcomeVisibleContext.toNegated(),
                        IsPhoneLayoutContext.negate()
                    )
                }
            ]
        });
    }

    override async run(
        accessor: ServicesAccessor,
        context?: { readonly session: ISession; readonly chat: IChat }
    ): Promise<void> {
        const telemetryService = accessor.get(ITelemetryService);
        logSessionsInteraction(telemetryService, 'openInVSCode');

        const openerService = accessor.get(IOpenerService);
        const productService = accessor.get(IProductService);
        const scheme =
            productService.quality === 'stable'
                ? 'vscode'
                : productService.quality === 'exploration'
                  ? 'vscode-exploration'
                  : productService.quality === 'insider'
                    ? 'vscode-insiders'
                    : productService.urlProtocol;

        const params = new URLSearchParams();
        params.set('windowId', '_blank');

        const target = context?.session ? context : resolveSessionCommandTarget(accessor, []);
        const activeSession = target?.session;
        if (!activeSession) {
            await openerService.open(URI.from({ scheme, query: params.toString() }), { openExternal: true });
            return;
        }

        const chat = target?.chat ?? activeSession.mainChat.get();
        const workspace = chat?.workspace.get();
        const folder = workspace?.folders[0];
        const rawFolderUri = workspace?.isVirtualWorkspace ? undefined : folder?.workingDirectory;

        const canOpenFolder = !!rawFolderUri && !!resolveRemoteFolderUri(rawFolderUri);

        if (!rawFolderUri || !canOpenFolder) {
            await openerService.open(URI.from({ scheme, query: params.toString() }), { openExternal: true });
            return;
        }

        // opens the remote folder in a new window from its wrapped host URI
        const folderUri = rawFolderUri.scheme === AGENT_HOST_SCHEME ? fromAgentHostUri(rawFolderUri) : rawFolderUri;
        params.set('session', (context?.chat.resource ?? activeSession.resource).toString());

        await openerService.open(
            URI.from({ scheme, authority: Schemas.file, path: folderUri.path, query: params.toString() }),
            { openExternal: true }
        );
    }
}

export class OpenInVSCodeWidgetContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.openInVSCode.widget';

    constructor(
        @IActionViewItemService actionViewItemService: IActionViewItemService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super();
        this._register(
            actionViewItemService.register(
                AgentsWindowMenus.TitleBarCenterRight,
                OpenInVSCodeAction.ID,
                (action, options) => {
                    return instantiationService.createInstance(
                        OpenInVSCodeTitleBarWidget,
                        action,
                        options,
                        OpenInVSCodeAction.ID
                    );
                },
                undefined
            )
        );
    }
}
