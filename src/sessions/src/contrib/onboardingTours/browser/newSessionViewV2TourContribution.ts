/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@vswork/workbench/common/contributions.js';
import { onboardingScenarioRegistry } from '@vswork/workbench/contrib/onboarding/common/onboardingRegistry.js';
import { IOnboardingScenarioService } from '@vswork/workbench/contrib/onboarding/common/onboardingScenarioService.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { IWorkbenchAssignmentService } from '@vswork/workbench/services/assignment/common/assignmentService.js';
import { IChatEntitlementService } from '@vswork/workbench/services/chat/common/chatEntitlementService.js';
import { getMainWindowHost, ISessionHostService } from '@vswork/workbench/services/sessions/browser/sessionHost.js';

import { NewSessionViewTourTrigger } from './newSessionViewTourTrigger.js';
import { resolveNewSessionViewV2TourVariation } from './newSessionViewV2TourVariation.js';
import { createNewSessionViewV2Tour, NEW_SESSION_VIEW_V2_TOUR_ID } from './tours/newSessionViewV2Tour.js';

class NewSessionViewV2TourContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'sessions.contrib.onboardingTours.newSessionViewV2Tour';

    constructor(
        @IOnboardingScenarioService
        onboardingScenarioService: IOnboardingScenarioService,
        @ISessionsService sessionsService: ISessionsService,
        @ISessionHostService sessionHostService: ISessionHostService,
        @IStorageService storageService: IStorageService,
        @IConfigurationService configurationService: IConfigurationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IChatEntitlementService chatEntitlementService: IChatEntitlementService,
        @IWorkbenchAssignmentService assignmentService: IWorkbenchAssignmentService,
        @ILogService logService: ILogService,
        @IProductService productService: IProductService
    ) {
        super();

        const enabledByDefault = productService.quality === 'insider';
        const trigger = this._register(
            new NewSessionViewTourTrigger(
                NEW_SESSION_VIEW_V2_TOUR_ID,
                onboardingScenarioService,
                sessionsService,
                getMainWindowHost(sessionHostService).session,
                storageService,
                configurationService,
                contextKeyService,
                chatEntitlementService
            )
        );
        this._register(
            onboardingScenarioRegistry.register(
                createNewSessionViewV2Tour(
                    trigger.signal,
                    () =>
                        resolveNewSessionViewV2TourVariation(configurationService, assignmentService, logService, {
                            defaultVariation: enabledByDefault ? 'workspaceAndModel' : 'default',
                            useTreatment: !enabledByDefault
                        }),
                    { enabledByDefault }
                )
            )
        );
    }
}

registerWorkbenchContribution2(
    NewSessionViewV2TourContribution.ID,
    NewSessionViewV2TourContribution,
    WorkbenchPhase.AfterRestored
);
