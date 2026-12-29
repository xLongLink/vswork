/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@vswork/workbench/common/contributions.js';
import { onboardingScenarioRegistry } from '@vswork/workbench/contrib/onboarding/common/onboardingRegistry.js';
import { IOnboardingScenarioService } from '@vswork/workbench/contrib/onboarding/common/onboardingScenarioService.js';
import { IGitHubService } from '@vswork/workbench/contrib/sessions/browser/github/githubService.js';
import { INewSessionComposerService } from '@vswork/workbench/contrib/sessions/browser/newSessionComposerService.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { IWorkbenchAssignmentService } from '@vswork/workbench/services/assignment/common/assignmentService.js';
import { IChatEntitlementService } from '@vswork/workbench/services/chat/common/chatEntitlementService.js';
import { getMainWindowHost, ISessionHostService } from '@vswork/workbench/services/sessions/browser/sessionHost.js';

import { NewSessionViewTourTrigger } from './newSessionViewTourTrigger.js';
import { NewSessionViewV3PromptRunner } from './newSessionViewV3Prompt.js';
import { createNewSessionViewV3Tour, NEW_SESSION_VIEW_V3_TOUR_ID } from './tours/newSessionViewV3Tour.js';

class NewSessionViewV3TourContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'sessions.contrib.onboardingTours.newSessionViewV3Tour';

    constructor(
        @IOnboardingScenarioService
        onboardingScenarioService: IOnboardingScenarioService,
        @ISessionsService private readonly _sessionsService: ISessionsService,
        @ISessionHostService sessionHostService: ISessionHostService,
        @IStorageService storageService: IStorageService,
        @IConfigurationService configurationService: IConfigurationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IChatEntitlementService chatEntitlementService: IChatEntitlementService,
        @INewSessionComposerService
        private readonly _newSessionComposerService: INewSessionComposerService,
        @IWorkbenchAssignmentService assignmentService: IWorkbenchAssignmentService,
        @IFileService fileService: IFileService,
        @IGitHubService gitHubService: IGitHubService,
        @ITelemetryService telemetryService: ITelemetryService,
        @ILogService logService: ILogService
    ) {
        super();

        const mainWindowSession = getMainWindowHost(sessionHostService).session;
        const trigger = this._register(
            new NewSessionViewTourTrigger(
                NEW_SESSION_VIEW_V3_TOUR_ID,
                onboardingScenarioService,
                this._sessionsService,
                mainWindowSession,
                storageService,
                configurationService,
                contextKeyService,
                chatEntitlementService
            )
        );
        const promptRunner = new NewSessionViewV3PromptRunner(
            assignmentService,
            configurationService,
            mainWindowSession,
            this._newSessionComposerService,
            fileService,
            gitHubService,
            telemetryService,
            logService
        );
        this._register(
            onboardingScenarioRegistry.register(
                createNewSessionViewV3Tour(trigger.signal, (token) => promptRunner.run(token))
            )
        );
    }
}

registerWorkbenchContribution2(
    NewSessionViewV3TourContribution.ID,
    NewSessionViewV3TourContribution,
    WorkbenchPhase.AfterRestored
);
