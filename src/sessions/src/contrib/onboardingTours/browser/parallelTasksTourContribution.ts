/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { disposableTimeout } from '@vswork/core/common/async.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { autorun, observableFromEvent, observableValue } from '@vswork/core/common/observable.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@vswork/workbench/common/contributions.js';
import { AgentsWindowUsage } from '@vswork/workbench/contrib/chat/common/agentsWindowUsage.js';
import { onboardingScenarioRegistry } from '@vswork/workbench/contrib/onboarding/common/onboardingRegistry.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { SessionsView, SessionsViewId } from '@vswork/workbench/contrib/sessions/browser/views/sessionsView.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import {
    getWindowHost,
    IFocusedSessionHostService,
    SessionHostKind
} from '@vswork/workbench/services/sessions/browser/sessionHost.js';
import { isSessionCreated, SessionStatus } from '@vswork/workbench/services/sessions/common/session.js';
import { IViewsService } from '@vswork/workbench/services/views/common/viewsService.js';

import { createParallelTasksTour } from './tours/parallelTasksTour.js';

const SESSION_COUNT_LIMIT = 3;
const SETTLE_DELAY_MS = 1_500;

export class ParallelTasksTourContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'sessions.contrib.onboardingTours.parallelTasksTour';

    private readonly _trigger = observableValue(this, false);
    private readonly _startedSessionId = observableValue<string | undefined>(this, undefined);

    constructor(
        @ISessionsManagementService
        sessionsManagementService: ISessionsManagementService,
        @ISessionsService sessionsService: ISessionsService,
        @IFocusedSessionHostService
        focusedSessionHostService: IFocusedSessionHostService,
        @IStorageService storageService: IStorageService,
        @IViewsService viewsService: IViewsService
    ) {
        super();

        const usage = new AgentsWindowUsage(storageService);
        const createdSessionCount = observableFromEvent(
            this,
            usage.onDidChangeCreatedSessionCount(this._store),
            () => usage.createdSessionCount
        );
        this._register(
            onboardingScenarioRegistry.register(
                createParallelTasksTour(this._trigger, async () => {
                    const view = await viewsService.openView<SessionsView>(SessionsViewId);
                    view?.setExpanded(true);
                })
            )
        );
        this._register(
            sessionsManagementService.onDidStartSession((session) =>
                this._startedSessionId.set(session.sessionId, undefined)
            )
        );
        this._register(
            autorun((reader) => {
                // A session started in the main window: the tour points at its sessions list, not at a chat window's session
                const host = focusedSessionHostService.focusedHost.read(reader);
                const session =
                    getWindowHost(host).kind === SessionHostKind.MainWindow ? host.session.read(reader) : undefined;
                const startedSessionId = this._startedSessionId.read(reader);
                const eligible =
                    sessionsService.initialRestoreComplete.read(reader) &&
                    createdSessionCount.read(reader) < SESSION_COUNT_LIMIT &&
                    session !== undefined &&
                    session.sessionId === startedSessionId &&
                    isSessionCreated(session, reader) &&
                    !session.isArchived.read(reader) &&
                    !session.isAutomation?.read(reader) &&
                    session.status.read(reader) === SessionStatus.InProgress;

                this._trigger.set(false, undefined);
                if (eligible) {
                    reader.store.add(disposableTimeout(() => this._trigger.set(true, undefined), SETTLE_DELAY_MS));
                }
            })
        );
    }
}

registerWorkbenchContribution2(
    ParallelTasksTourContribution.ID,
    ParallelTasksTourContribution,
    WorkbenchPhase.AfterRestored
);
