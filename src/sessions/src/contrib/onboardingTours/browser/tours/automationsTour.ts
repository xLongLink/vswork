/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { constObservable } from '@vswork/core/common/observable.js';
import { localize } from '@vswork/core/nls.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { EditorPartModalVisibleContext } from '@vswork/workbench/common/contextkeys.js';
import { ChatContextKeys } from '@vswork/workbench/contrib/chat/common/actions/chatContextKeys.js';
import { ChatAutomationsEnabledContext } from '@vswork/workbench/contrib/chat/common/automations/automationsEnabled.js';
import {
    ISpotlightPayload,
    SPOTLIGHT_PRESENTATION_KIND
} from '@vswork/workbench/contrib/onboarding/browser/spotlight/spotlightTypes.js';
import { onboardingScenarioRegistry } from '@vswork/workbench/contrib/onboarding/common/onboardingRegistry.js';
import { IOnboardingScenario } from '@vswork/workbench/contrib/onboarding/common/onboardingScenario.js';
import { AUTOMATIONS_TOUR_SEEN_KEY } from '@vswork/workbench/contrib/sessions/browser/automationsConstants.js';
import { SessionsWelcomeVisibleContext } from '@vswork/workbench/contrib/sessions/common/contextkeys.js';
import { ChatEntitlementContextKeys } from '@vswork/workbench/services/chat/common/chatEntitlementService.js';

import { NewSessionOnboardingHandoffContext } from '../../../../common/agentsWindowContextKeys.js';

export const AUTOMATIONS_TOUR_ID = 'sessions.onboarding.automations';

onboardingScenarioRegistry.registerDescriptor({ id: AUTOMATIONS_TOUR_ID });

/** Introduces agent-assisted creation once, using the target shared by both catalogue states. */
export function createAutomationsTour(): IOnboardingScenario<ISpotlightPayload> {
    return {
        id: AUTOMATIONS_TOUR_ID,
        seenKey: AUTOMATIONS_TOUR_SEEN_KEY,
        when: ContextKeyExpr.and(
            ChatContextKeys.enabled,
            ChatAutomationsEnabledContext,
            ChatEntitlementContextKeys.Entitlement.signedOut.toNegated(),
            EditorPartModalVisibleContext.toNegated(),
            NewSessionOnboardingHandoffContext.toNegated(),
            SessionsWelcomeVisibleContext.toNegated()
        ),
        // The creation action checks nudge eligibility before explicitly running this tour.
        trigger: { kind: 'observable', signal: constObservable(false) },
        presentation: {
            kind: SPOTLIGHT_PRESENTATION_KIND,
            payload: {
                steps: [
                    {
                        id: 'createWithAgent',
                        targetId: 'sessions.automations.create',
                        title: localize('sessions.onboarding.automations.title', 'Create with agent'),
                        description: localize(
                            'sessions.onboarding.automations.description',
                            'Closes Automations and starts a new session draft. Describe what you want automated and the agent sets it up.'
                        ),
                        nextButtonLabel: localize('sessions.onboarding.automations.gotIt', 'Got It'),
                        advanceOnTargetClick: 'advanceOnly',
                        hideNext: false,
                        missingTarget: { kind: 'abort' }
                    }
                ]
            }
        }
    };
}
