/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode } from '@vswork/core/common/keyCodes.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Action2 } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { ToggleTitleBarConfigAction } from '../../../../../browser/parts/titlebar/titlebarActions.js';
import { IsCompactTitleBarContext } from '../../../../../common/contextkeys.js';
import { ChatContextKeys } from '../../../common/actions/chatContextKeys.js';
import { ChatConfiguration } from '../../../common/constants.js';
import { CHAT_CATEGORY } from '../../actions/chatActions.js';
import {
    IAgentSession,
    IMarshalledAgentSessionContext,
    isMarshalledAgentSessionContext
} from '../agentSessionsModel.js';
import { IAgentSessionsService } from '../agentSessionsService.js';
import { inAgentSessionProjection } from './agentSessionProjection.js';
import { IAgentSessionProjectionService } from './agentSessionProjectionService.js';

//#region Enter Agent Session Projection

export class EnterAgentSessionProjectionAction extends Action2 {
    static readonly ID = 'agentSession.enterAgentSessionProjection';

    constructor() {
        super({
            id: EnterAgentSessionProjectionAction.ID,
            title: localize2('enterAgentSessionProjection', 'Enter Agent Session Projection'),
            category: CHAT_CATEGORY,
            f1: false,
            precondition: ContextKeyExpr.and(
                ChatContextKeys.enabled,
                ContextKeyExpr.has(`config.${ChatConfiguration.AgentSessionProjectionEnabled}`),
                inAgentSessionProjection.negate()
            )
        });
    }

    override async run(
        accessor: ServicesAccessor,
        context?: IAgentSession | IMarshalledAgentSessionContext
    ): Promise<void> {
        const projectionService = accessor.get(IAgentSessionProjectionService);
        const agentSessionsService = accessor.get(IAgentSessionsService);

        let session: IAgentSession | undefined;
        if (context) {
            if (isMarshalledAgentSessionContext(context)) {
                session = agentSessionsService.getSession(context.session.resource);
            } else {
                session = context;
            }
        }

        if (session) {
            await projectionService.enterProjection(session);
        }
    }
}

//#endregion

//#region Exit Agent Session Projection

export class ExitAgentSessionProjectionAction extends Action2 {
    static readonly ID = 'agentSession.exitAgentSessionProjection';

    constructor() {
        super({
            id: ExitAgentSessionProjectionAction.ID,
            title: localize2('exitAgentSessionProjection', 'Exit Agent Session Projection'),
            category: CHAT_CATEGORY,
            f1: true,
            precondition: ContextKeyExpr.and(ChatContextKeys.enabled, inAgentSessionProjection),
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                primary: KeyCode.Escape,
                when: inAgentSessionProjection
            }
        });
    }

    override async run(accessor: ServicesAccessor): Promise<void> {
        const projectionService = accessor.get(IAgentSessionProjectionService);
        await projectionService.exitProjection();
    }
}

//#endregion

//#region Toggle Agent Quick Input

export class ToggleUnifiedAgentsBarAction extends ToggleTitleBarConfigAction {
    constructor() {
        super(
            ChatConfiguration.UnifiedAgentsBar,
            localize('toggle.agentQuickInput', 'Agent Quick Input'),
            localize(
                'toggle.agentQuickInputDescription',
                'Toggle Agent Quick Input, replacing the classic command center search box.'
            ),
            7,
            ContextKeyExpr.and(
                ChatContextKeys.enabled,
                IsCompactTitleBarContext.negate(),
                ChatContextKeys.supported,
                ContextKeyExpr.has('config.window.commandCenter')
            )
        );
    }
}

//#endregion
