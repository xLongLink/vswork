/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event, Relay } from '@vswork/core/common/event.js';
import { appendEscapedMarkdownInlineCode } from '@vswork/core/common/htmlContent.js';
import { Lazy } from '@vswork/core/common/lazy.js';
import { Disposable, isDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../common/contributions.js';
import { onboardingSequenceStepPresentationRegistry } from '../common/onboardingSequence.js';
import {
    IOnboardingTryoutPresentationDefinition,
    IOnboardingTryoutService,
    onboardingTryoutPresentationRegistry,
    parseOnboardingTryoutArguments,
    registerOnboardingTryoutPresentation,
    RUN_ONBOARDING_TRYOUT_COMMAND_ID
} from '../common/onboardingTryout.js';
import { GUIDED_TRYOUT_PRESENTATION_KIND, GuidedTryoutPresentation } from './guidedTryoutPresentation.js';
import { EditorSampleTryoutPresentation } from './onboardingSamplePresentation.js';
import { CommandTryoutPresentation, ViewTryoutPresentation } from './onboardingTryoutActions.js';
import { runOnboardingTryout } from './onboardingTryoutRunner.js';
import { OnboardingTryoutService } from './onboardingTryoutService.js';
import './onboardingTryoutUrlHandler.js';

registerSingleton(IOnboardingTryoutService, OnboardingTryoutService, InstantiationType.Delayed);

export class OnboardingTryoutContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.onboardingTryouts';

    constructor(
        @IInstantiationService instantiationService: IInstantiationService,
        @ITextModelService textModelService: ITextModelService
    ) {
        super();
        this.registerPresentation('command', () => instantiationService.createInstance(CommandTryoutPresentation));
        this.registerPresentation('openView', () => instantiationService.createInstance(ViewTryoutPresentation));
        const guided = new Lazy(() => this._register(new GuidedTryoutPresentation()));
        this._register(
            onboardingTryoutPresentationRegistry.register({
                kind: GUIDED_TRYOUT_PRESENTATION_KIND,
                onDidChangeAvailability: Event.any(
                    onboardingTryoutPresentationRegistry.onDidChange,
                    onboardingSequenceStepPresentationRegistry.onDidChange
                ),
                getAvailability: (scenario) => guided.value.getAvailability(scenario),
                prepare: (scenario, context) => guided.value.prepare(scenario, context)
            })
        );
        const samples = this.registerPresentation('editorSample', () =>
            instantiationService.createInstance(EditorSampleTryoutPresentation)
        );
        this._register(
            textModelService.registerTextModelContentProvider(Schemas.vscodeOnboardingSample, {
                provideTextContent: (resource) => samples.value.provideTextContent(resource)
            })
        );
    }

    private registerPresentation<TPayload, T extends IOnboardingTryoutPresentationDefinition<TPayload>>(
        kind: string,
        create: () => T
    ): Lazy<T> {
        const changes = this._register(new Relay<void>());
        const presentation = new Lazy(() => {
            const value = create();
            if (isDisposable(value)) {
                this._register(value);
            }
            changes.input = value.onDidChangeAvailability ?? Event.None;
            return value;
        });
        this._register(
            registerOnboardingTryoutPresentation({
                kind,
                onDidChangeAvailability: changes.event,
                isPayload: (value): value is TPayload => presentation.value.isPayload(value),
                getAvailability: (payload) => presentation.value.getAvailability(payload),
                prepare: (payload, context) => presentation.value.prepare(payload, context)
            })
        );
        return presentation;
    }
}

registerWorkbenchContribution2(
    OnboardingTryoutContribution.ID,
    OnboardingTryoutContribution,
    WorkbenchPhase.BlockRestore
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: RUN_ONBOARDING_TRYOUT_COMMAND_ID,
                title: localize2('onboarding.tryout.run', 'Try Feature Example')
            });
        }

        async run(accessor: ServicesAccessor, ...args: unknown[]) {
            const tryoutService = accessor.get(IOnboardingTryoutService);
            const commandService = accessor.get(ICommandService);
            const notificationService = accessor.get(INotificationService);
            const logService = accessor.get(ILogService);
            return runOnboardingTryout(
                parseOnboardingTryoutArguments(args),
                CancellationToken.None,
                tryoutService,
                commandService,
                notificationService,
                logService
            );
        }
    }
);

async function pickTryout(accessor: ServicesAccessor): Promise<string | undefined> {
    const tryoutService = accessor.get(IOnboardingTryoutService);
    const quickInputService = accessor.get(IQuickInputService);
    const items = tryoutService.getTryouts().flatMap((scenario) => {
        const availability = tryoutService.getAvailability(scenario.id);
        return availability.kind === 'hidden'
            ? []
            : [
                  {
                      id: scenario.id,
                      label: scenario.tryout.title,
                      description: scenario.id,
                      detail: availability.kind === 'unavailable' ? availability.message : scenario.tryout.description
                  }
              ];
    });
    const picked = await quickInputService.pick(items, {
        placeHolder: localize('onboarding.tryout.pick', 'Select a feature example'),
        matchOnDescription: true
    });
    return picked?.id;
}

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'developer.onboarding.copyTryoutLink',
                title: localize2('onboarding.tryout.copyLink', 'Copy Feature Example Link'),
                category: Categories.Developer,
                f1: true
            });
        }

        async run(accessor: ServicesAccessor): Promise<void> {
            const tryoutService = accessor.get(IOnboardingTryoutService);
            const clipboardService = accessor.get(IClipboardService);
            const id = await pickTryout(accessor);
            const scenario = id && tryoutService.getTryout(id);
            if (scenario) {
                await clipboardService.writeText(
                    appendEscapedMarkdownInlineCode(`try(${scenario.id},${scenario.tryout.title})`)
                );
            }
        }
    }
);
