/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { autorun, IObservable, observableSignalFromEvent, observableValue } from '@vswork/core/common/observable.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { AgentsWindowUsage } from '@vswork/workbench/contrib/chat/common/agentsWindowUsage.js';
import {
    IOnboardingScenarioService,
    isOnboardingDeveloperModeEnabled
} from '@vswork/workbench/contrib/onboarding/common/onboardingScenarioService.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { SessionWorkspacePickerVisibleContext } from '@vswork/workbench/contrib/sessions/common/contextkeys.js';
import {
    ChatEntitlement,
    IChatEntitlementService
} from '@vswork/workbench/services/chat/common/chatEntitlementService.js';
import { ISession, isSessionCreated } from '@vswork/workbench/services/sessions/common/session.js';

const MAX_REQUESTS_FOR_TOUR = 1;
/** Drives a new-session view tour using the V2 eligibility and readiness criteria. */
export class NewSessionViewTourTrigger extends Disposable {
    private readonly _usage: AgentsWindowUsage;
    private readonly _trigger = observableValue<boolean>(this, false);
    readonly signal: IObservable<boolean> = this._trigger;

    constructor(
        private readonly _tourId: string,
        private readonly _onboardingScenarioService: IOnboardingScenarioService,
        private readonly _sessionsService: Pick<ISessionsService, 'initialRestoreComplete'>,
        /** The session the main window shows, whose new-session view the tour guides through. */
        private readonly _mainWindowSession: IObservable<ISession | undefined>,
        storageService: IStorageService,
        private readonly _configurationService: IConfigurationService,
        private readonly _contextKeyService: IContextKeyService,
        private readonly _chatEntitlementService: IChatEntitlementService
    ) {
        super();
        this._usage = new AgentsWindowUsage(storageService);

        if (!this._isEligibleUser()) {
            return;
        }

        const contextChanged = observableSignalFromEvent(this, this._contextKeyService.onDidChangeContext);
        this._register(
            autorun((reader) => {
                contextChanged.read(reader);
                this._sessionsService.initialRestoreComplete.read(reader);
                if (this._isTriggeredOrShown()) {
                    return;
                }
                const activeSession = this._mainWindowSession.read(reader);
                const newSessionViewOpen = !activeSession || !isSessionCreated(activeSession, reader);
                const loggedIn = this._chatEntitlementService.entitlementObs.read(reader) !== ChatEntitlement.Unknown;
                if (!newSessionViewOpen || !loggedIn) {
                    return;
                }
                if (this._isReady()) {
                    this._trigger.set(true, undefined);
                }
            })
        );
    }

    private _isEligibleUser(): boolean {
        if (isOnboardingDeveloperModeEnabled(this._configurationService, this._tourId)) {
            return true;
        }
        const requestsSent = this._usage.createdSessionCount;
        return requestsSent <= MAX_REQUESTS_FOR_TOUR;
    }

    private _isTriggeredOrShown(): boolean {
        return this._trigger.get() || this._onboardingScenarioService.hasBeenShown(this._tourId);
    }

    private _isReady(): boolean {
        const activeSession = this._mainWindowSession.get();
        const newSessionViewOpen = !activeSession || !isSessionCreated(activeSession);
        return (
            this._sessionsService.initialRestoreComplete.get() &&
            newSessionViewOpen &&
            this._chatEntitlementService.entitlement !== ChatEntitlement.Unknown &&
            this._contextKeyService.getContextKeyValue<boolean>(SessionWorkspacePickerVisibleContext.key) === true
        );
    }
}
