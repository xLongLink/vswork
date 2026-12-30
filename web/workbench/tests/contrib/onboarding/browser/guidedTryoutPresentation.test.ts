/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import {
    GUIDED_TRYOUT_PRESENTATION_KIND,
    GuidedTryoutPresentation
} from '../../../../src/contrib/onboarding/browser/guidedTryoutPresentation.js';
import {
    IOnboardingRunResult,
    IOnboardingScenario,
    OnboardingDismissReason,
    OnboardingOutcome
} from '../../../../src/contrib/onboarding/common/onboardingScenario.js';
import {
    IOnboardingSequenceStep,
    IOnboardingSequenceStepContext,
    IOnboardingSequenceStepPresentation,
    IOnboardingSequenceStepResult,
    onboardingSequenceStepPresentationRegistry
} from '../../../../src/contrib/onboarding/common/onboardingSequence.js';
import {
    IOnboardingTryoutPresentation,
    IOnboardingTryoutRunContext,
    OnboardingTryoutAvailability,
    OnboardingTryoutPreparation,
    onboardingTryoutPresentationRegistry
} from '../../../../src/contrib/onboarding/common/onboardingTryout.js';
import { IGuidedTryoutPayload } from '../../../../src/contrib/onboarding/common/onboardingTryoutActions.js';

class TestLaunchPresentation implements IOnboardingTryoutPresentation {
    readonly kind = 'test.launch';
    readonly events: string[] = [];
    availability: OnboardingTryoutAvailability = { kind: 'ready' };
    targetScope: string | undefined;

    getAvailability(): OnboardingTryoutAvailability {
        this.events.push('availability');
        return this.availability;
    }

    prepare(scenario: IOnboardingScenario): Promise<OnboardingTryoutPreparation> {
        return asPromise(() => {
            this.events.push(`prepare:${scenario.presentation.kind}`);
            return {
                kind: 'ready',
                run: () =>
                    asPromise(() => {
                        this.events.push('launch');
                        return { kind: 'opened', targetScope: this.targetScope };
                    })
            };
        });
    }
}

class TestGuidanceStep implements IOnboardingSequenceStepPresentation {
    readonly kind = 'test.guidance';
    readonly countsAsVisualStep = true;
    action: IOnboardingSequenceStepResult = { action: 'next', shown: true };

    constructor(private readonly events: string[]) {}

    runStep(
        step: IOnboardingSequenceStep,
        context: IOnboardingSequenceStepContext
    ): Promise<IOnboardingSequenceStepResult> {
        return asPromise(() => {
            this.events.push(
                `guide:${step.id}:${context.visualStepIndex + 1}/${context.visualStepCount}:${context.targetScope ?? 'global'}`
            );
            return this.action;
        });
    }
}

suite('GuidedTryoutPresentation', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    function createScenario(
        stepKind = 'test.guidance',
        launchKind = 'test.launch'
    ): IOnboardingScenario<IGuidedTryoutPayload> {
        return {
            id: 'test.guided',
            trigger: { kind: 'command', commandId: 'workbench.action.onboarding.tryFeature' },
            tryout: { title: 'Guided example', description: 'Open and highlight a control.' },
            presentation: {
                kind: GUIDED_TRYOUT_PRESENTATION_KIND,
                payload: {
                    launch: { kind: launchKind, payload: { target: 'view' } },
                    steps: [{ id: 'control', kind: stepKind, payload: { targetId: 'test.control' } }],
                    unavailableMessage: 'The control could not be highlighted.'
                }
            }
        };
    }

    function createContext(token = CancellationToken.None): IOnboardingTryoutRunContext {
        return { id: 'test.guided', token, store: disposables.add(new DisposableStore()) };
    }

    function registerLaunchAndGuidance() {
        const launch = new TestLaunchPresentation();
        const guidance = new TestGuidanceStep(launch.events);
        disposables.add(onboardingTryoutPresentationRegistry.register(launch));
        disposables.add(onboardingSequenceStepPresentationRegistry.register(guidance));
        return { launch, guidance };
    }

    test('launches before showing guidance and returns the launch result', async () => {
        const { launch } = registerLaunchAndGuidance();
        launch.targetScope = 'prepared-instance';
        const presentation = disposables.add(new GuidedTryoutPresentation());
        const scenario = createScenario();

        const availability = presentation.getAvailability(scenario);
        const preparation = await presentation.prepare(scenario, createContext());
        assert.strictEqual(preparation.kind, 'ready');
        if (preparation.kind !== 'ready') {
            return;
        }
        const eventsBeforeRun = [...launch.events];
        const result = await preparation.run();

        assert.deepStrictEqual(
            { availability, eventsBeforeRun, result, events: launch.events },
            {
                availability: { kind: 'ready' },
                eventsBeforeRun: ['availability', 'prepare:test.launch'],
                result: { kind: 'opened', targetScope: 'prepared-instance' },
                events: [
                    'availability',
                    'prepare:test.launch',
                    'availability',
                    'launch',
                    'guide:control:1/1:prepared-instance'
                ]
            }
        );
    });

    test('does not prepare when a guidance kind is unavailable', async () => {
        const launch = new TestLaunchPresentation();
        disposables.add(onboardingTryoutPresentationRegistry.register(launch));
        const presentation = disposables.add(new GuidedTryoutPresentation());
        const scenario = createScenario('missing.guidance');

        const availability = presentation.getAvailability(scenario);
        const preparation = await presentation.prepare(scenario, createContext());

        assert.deepStrictEqual(
            { availability, preparation, events: launch.events },
            {
                availability: { kind: 'unavailable', message: 'The control could not be highlighted.' },
                preparation: { kind: 'unavailable', message: 'The control could not be highlighted.' },
                events: []
            }
        );
    });

    for (const { action, outcome, dismissReason } of [
        { action: 'next', outcome: OnboardingOutcome.Completed, dismissReason: OnboardingDismissReason.Completed },
        { action: 'skipSequence', outcome: OnboardingOutcome.Skipped, dismissReason: OnboardingDismissReason.EscapeKey }
    ] as const) {
        test(`reports the launch and ${outcome} guidance without changing the launch result`, async () => {
            const { launch, guidance } = registerLaunchAndGuidance();
            launch.targetScope = 'prepared-instance';
            guidance.action = { action, shown: true, dismissReason };
            const outcomes: IOnboardingRunResult[] = [];
            const presentation = disposables.add(new GuidedTryoutPresentation());
            const preparation = await presentation.prepare(createScenario(), {
                ...createContext(),
                onDidLaunch: (kind) => launch.events.push(`reported:${kind}`),
                onDidFinishGuidance: (result) => outcomes.push(result)
            });
            assert.strictEqual(preparation.kind, 'ready');
            if (preparation.kind !== 'ready') {
                return;
            }
            const result = await preparation.run();
            assert.deepStrictEqual(
                {
                    result,
                    events: launch.events
                        .filter(
                            (event) => event === 'launch' || event.startsWith('reported:') || event.startsWith('guide:')
                        )
                        .map((event) => (event.startsWith('guide:') ? 'guide' : event)),
                    outcomes: outcomes.map(({ outcome, shown, dismissReason }) => ({ outcome, shown, dismissReason }))
                },
                {
                    result: { kind: 'opened', targetScope: 'prepared-instance' },
                    events: ['launch', 'reported:opened', 'guide'],
                    outcomes: [{ outcome, shown: true, dismissReason }]
                }
            );
        });
    }

    test('reports missing guidance after the target UI has opened', async () => {
        const { launch, guidance } = registerLaunchAndGuidance();
        guidance.action = { action: 'abort', shown: false };
        const presentation = disposables.add(new GuidedTryoutPresentation());
        const preparation = await presentation.prepare(createScenario(), createContext());
        assert.strictEqual(preparation.kind, 'ready');
        if (preparation.kind !== 'ready') {
            return;
        }

        const result = await preparation.run();
        assert.deepStrictEqual(
            { result, events: launch.events },
            {
                result: { kind: 'unavailable', message: 'The control could not be highlighted.' },
                events: ['prepare:test.launch', 'availability', 'launch', 'guide:control:1/1:global']
            }
        );
    });

    test('cancellation after launch prevents guidance', async () => {
        const cancellation = disposables.add(new CancellationTokenSource());
        const launch = new TestLaunchPresentation();
        launch.prepare = () =>
            asPromise(() => ({
                kind: 'ready',
                run: () =>
                    asPromise(() => {
                        launch.events.push('launch');
                        cancellation.cancel();
                        return { kind: 'opened' };
                    })
            }));
        const guidance = new TestGuidanceStep(launch.events);
        disposables.add(onboardingTryoutPresentationRegistry.register(launch));
        disposables.add(onboardingSequenceStepPresentationRegistry.register(guidance));
        const presentation = disposables.add(new GuidedTryoutPresentation());
        const preparation = await presentation.prepare(createScenario(), createContext(cancellation.token));
        assert.strictEqual(preparation.kind, 'ready');
        if (preparation.kind !== 'ready') {
            return;
        }

        const result = await preparation.run();
        assert.deepStrictEqual(
            { result, events: launch.events },
            { result: { kind: 'cancelled' }, events: ['availability', 'launch'] }
        );
    });

    test('rejects recursive guided launches', () => {
        const presentation = disposables.add(new GuidedTryoutPresentation());
        const scenario = createScenario('test.guidance', GUIDED_TRYOUT_PRESENTATION_KIND);
        assert.throws(() => presentation.getAvailability(scenario), /invalid presentation/);
    });

    test('forwards launch unavailability without preparing', () => {
        const { launch } = registerLaunchAndGuidance();
        launch.availability = { kind: 'unavailable', message: 'Open a workspace first.' };
        const presentation = disposables.add(new GuidedTryoutPresentation());
        const scenario = createScenario();

        assert.deepStrictEqual(presentation.getAvailability(scenario), {
            kind: 'unavailable',
            message: 'Open a workspace first.'
        });
    });
});
