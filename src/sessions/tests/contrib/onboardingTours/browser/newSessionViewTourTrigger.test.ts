/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mainWindow } from '@vswork/core/browser/window.js';
import { Event } from '@vswork/core/common/event.js';
import { observableValue } from '@vswork/core/common/observable.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { InMemoryStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { ChatContextKeys } from '@vswork/workbench/contrib/chat/common/actions/chatContextKeys.js';
import {
    findOnboardingTarget,
    markOnboardingTarget
} from '@vswork/workbench/contrib/onboarding/browser/spotlight/onboardingTarget.js';
import { IOnboardingScenarioService } from '@vswork/workbench/contrib/onboarding/common/onboardingScenarioService.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import {
    IsNewChatSessionContext,
    SessionHasWorkspaceContext
} from '@vswork/workbench/contrib/sessions/common/contextkeys.js';
import { noSessionPickerVisibility } from '@vswork/workbench/contrib/sessions/common/sessionPickerVisibility.js';
import {
    ChatEntitlement,
    ChatEntitlementContextKeys,
    IChatEntitlementService
} from '@vswork/workbench/services/chat/common/chatEntitlementService.js';
import { ITestSessionWithChat } from '@vswork/workbench/tests/contrib/sessions/browser/sessionHostTestUtils.js';

import { AgentHostSessionTypesAvailableContext } from '../../../../src/common/agentsWindowContextKeys.js';
import { NewSessionViewTourTrigger } from '../../../../src/contrib/onboardingTours/browser/newSessionViewTourTrigger.js';
import { createNewSessionViewTour } from '../../../../src/contrib/onboardingTours/browser/tours/newSessionViewTour.js';
import {
    createNewSessionViewV2Tour,
    NEW_SESSION_VIEW_V2_TOUR_ID
} from '../../../../src/contrib/onboardingTours/browser/tours/newSessionViewV2Tour.js';
import {
    createNewSessionViewV3Tour,
    NEW_SESSION_VIEW_V3_TOUR_ID
} from '../../../../src/contrib/onboardingTours/browser/tours/newSessionViewV3Tour.js';
import { TOTAL_SESSIONS_KEY } from '../../../../src/contrib/sessions/browser/sessionsLifecycleTracker.js';
import {
    createSessionsPartTestHarness,
    createTestActiveSession,
    getSessionPickerVisibility,
    renderTestPanes
} from '../../../browser/sessionViewTestUtils.js';

suite('NewSessionViewTourTrigger', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    function createHarness(
        options: { restored?: boolean; entitlement?: ChatEntitlement; requestsSent?: number; shown?: boolean } = {}
    ) {
        const fixture = createSessionsPartTestHarness(disposables);
        const { content, configurationService, contextKeyService } = fixture;
        const initialRestoreComplete = observableValue('initialRestoreComplete', options.restored ?? true);
        const activeSession = observableValue<ITestSessionWithChat | undefined>('activeSession', undefined);
        const sessionsService = new (class extends mock<ISessionsService>() {
            readonly activeSession = activeSession;
            override readonly initialRestoreComplete = initialRestoreComplete;
        })();
        const entitlement = observableValue('entitlement', options.entitlement ?? ChatEntitlement.Available);
        const entitlementService = new (class extends mock<IChatEntitlementService>() {
            override readonly onDidChangeEntitlement = Event.None;
            override readonly entitlementObs = entitlement;
            override get entitlement(): ChatEntitlement {
                return entitlement.get();
            }
        })();
        const onboardingService = new (class extends mock<IOnboardingScenarioService>() {
            override hasBeenShown(): boolean {
                return options.shown ?? false;
            }
        })();
        const storageService = disposables.add(new InMemoryStorageService());
        storageService.store(
            TOTAL_SESSIONS_KEY,
            options.requestsSent ?? 0,
            StorageScope.APPLICATION,
            StorageTarget.MACHINE
        );
        const triggers = [NEW_SESSION_VIEW_V2_TOUR_ID, NEW_SESSION_VIEW_V3_TOUR_ID].map((id) =>
            disposables.add(
                new NewSessionViewTourTrigger(
                    id,
                    onboardingService,
                    sessionsService,
                    sessionsService.activeSession,
                    storageService,
                    configurationService,
                    contextKeyService,
                    entitlementService
                )
            )
        );
        const open = (
            visible: readonly (ITestSessionWithChat | undefined)[],
            active: ITestSessionWithChat | undefined
        ) => {
            activeSession.set(active, undefined);
            renderTestPanes(content, visible, active);
        };
        return {
            ...fixture,
            initialRestoreComplete,
            entitlement,
            triggers,
            open,
            signals: () => triggers.map((trigger) => trigger.signal.get())
        };
    }

    test('waits for the actual visible-session restore before triggering', () => {
        const { open, chatViews, initialRestoreComplete, signals } = createHarness({ restored: false });
        open([undefined], undefined);
        chatViews[0].inputPickerVisibility.setVisible('workspace', true);

        const beforeRestore = signals();
        initialRestoreComplete.set(true, undefined);

        assert.deepStrictEqual(
            { beforeRestore, afterRestore: signals() },
            { beforeRestore: [false, false], afterRestore: [true, true] }
        );
    });

    test('V2 and V3 use the active empty composer for trigger readiness and workspace-step eligibility', () => {
        const { content, open, chatViews, contextKeyService, triggers, signals } = createHarness();
        const existing = createTestActiveSession('existing');
        open([existing, undefined], existing);
        const composer = chatViews.find((view) => view.kind === 'newSession')!;
        const v2 = createNewSessionViewV2Tour(triggers[0].signal);
        const v3 = createNewSessionViewV3Tour(triggers[1].signal, () => true);
        const v2Workspace = v2.presentation.payload.steps[0];
        const v3Workspace = v3.presentation.payload.steps[0].payload as typeof v2Workspace;
        const workspaceSteps = () =>
            [v2Workspace, v3Workspace].map((step) => contextKeyService.contextMatchesRules(step.when));
        ChatContextKeys.enabled.bindTo(contextKeyService).set(true);
        AgentHostSessionTypesAvailableContext.bindTo(contextKeyService).set(true);
        ChatEntitlementContextKeys.Entitlement.signedOut.bindTo(contextKeyService).set(false);
        IsNewChatSessionContext.bindTo(contextKeyService).set(true);
        const scenarioEligible = [v2, v3].map((scenario) => contextKeyService.contextMatchesRules(scenario.when));

        open([existing, undefined], undefined);
        const beforeRender = { signals: signals(), workspaceSteps: workspaceSteps() };
        const target = document.createElement('button');
        target.textContent = 'Workspace';
        composer.element.appendChild(target);
        disposables.add(markOnboardingTarget(target, v2Workspace.targetId));
        composer.inputPickerVisibility.setVisible('workspace', true);
        const afterRender = { signals: signals(), workspaceSteps: workspaceSteps() };
        SessionHasWorkspaceContext.bindTo(contextKeyService).set(true);

        assert.deepStrictEqual(
            {
                scenarioEligible,
                beforeRender,
                afterRender,
                visibleTarget: findOnboardingTarget(mainWindow, v2Workspace.targetId) === target,
                global: getSessionPickerVisibility(contextKeyService),
                local: getSessionPickerVisibility(contextKeyService, content.getSessionView(undefined)!.element),
                afterWorkspaceSelection: workspaceSteps()
            },
            {
                scenarioEligible: [true, true],
                beforeRender: { signals: [false, false], workspaceSteps: [false, false] },
                afterRender: { signals: [true, true], workspaceSteps: [true, true] },
                visibleTarget: true,
                global: { ...noSessionPickerVisibility, workspace: true },
                local: { ...noSessionPickerVisibility, workspace: true },
                afterWorkspaceSelection: [false, false]
            }
        );
    });

    test('inactive and hidden composers cannot trigger either tour, and all picker steps follow the active view', () => {
        const { open, part, chatViews, contextKeyService, triggers, signals } = createHarness();
        const existing = createTestActiveSession('existing');
        open([undefined, existing], existing);
        const composer = chatViews.find((view) => view.kind === 'newSession')!;
        composer.inputPickerVisibility.setVisible('workspace', true);
        composer.inputPickerVisibility.setVisible('harness', true);
        composer.inputPickerVisibility.setVisible('isolation', true);
        const steps = createNewSessionViewTour(triggers[0].signal).presentation.payload.steps;
        const eligibleSteps = () => steps.map((step) => contextKeyService.contextMatchesRules(step.when));
        const inactive = { signals: signals(), steps: eligibleSteps() };
        part.setContentVisible(false);
        open([undefined, existing], undefined);
        const hidden = { signals: signals(), steps: eligibleSteps() };
        part.setContentVisible(true);

        assert.deepStrictEqual(
            { inactive, hidden, active: { signals: signals(), steps: eligibleSteps() } },
            {
                inactive: { signals: [false, false], steps: [false, false, false] },
                hidden: { signals: [false, false], steps: [false, false, false] },
                active: { signals: [true, true], steps: [true, true, true] }
            }
        );
    });

    test('remains eligible at the one-session threshold', () => {
        const { open, chatViews, signals } = createHarness({ requestsSent: 1 });
        open([undefined], undefined);
        chatViews[0].inputPickerVisibility.setVisible('workspace', true);
        assert.deepStrictEqual(signals(), [true, true]);
    });

    for (const options of [{ entitlement: ChatEntitlement.Unknown }, { requestsSent: 2 }, { shown: true }]) {
        test(`preserves eligibility guards with scoped picker state: ${JSON.stringify(options)}`, () => {
            const { open, chatViews, signals } = createHarness(options);
            open([undefined], undefined);
            chatViews[0].inputPickerVisibility.setVisible('workspace', true);

            assert.deepStrictEqual(signals(), [false, false]);
        });
    }
});
