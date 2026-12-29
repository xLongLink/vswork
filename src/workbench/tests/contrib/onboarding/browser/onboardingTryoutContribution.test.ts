/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ITextModelContentProvider, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IQuickInputService, IQuickPickItem } from '@vswork/platform/quickinput/common/quickInput.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import sinon from 'sinon';

import { OnboardingTryoutContribution } from '../../../../src/contrib/onboarding/browser/onboardingTryout.contribution.js';
import {
    IOnboardingTryoutScenario,
    IOnboardingTryoutService,
    onboardingTryoutPresentationRegistry,
    RUN_ONBOARDING_TRYOUT_COMMAND_ID
} from '../../../../src/contrib/onboarding/common/onboardingTryout.js';

suite('Lazy tryout presentations', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    teardown(() => sinon.restore());

    test('registers metadata and a restoring sample provider without constructing presentations', () => {
        const instantiation = store.add(new TestInstantiationService());
        const create = sinon.spy(instantiation, 'createInstance');
        const providers = new Map<string, ITextModelContentProvider>();
        const resolver = upcastPartial<ITextModelService>({
            registerTextModelContentProvider: (scheme, provider) => {
                providers.set(scheme, provider);
                return toDisposable(() => providers.delete(scheme));
            }
        });
        const contribution = store.add(new OnboardingTryoutContribution(instantiation, resolver));
        const registered = ['command', 'openView', 'guidedTryout', 'editorSample'].map(
            (kind) => !!onboardingTryoutPresentationRegistry.get(kind)
        );
        const sampleProvider = providers.has(Schemas.vscodeOnboardingSample);
        contribution.dispose();
        assert.deepStrictEqual(
            { registered, sampleProvider, constructions: create.callCount, providers: providers.size },
            { registered: [true, true, true, true], sampleProvider: true, constructions: 0, providers: 0 }
        );
    });

    test('resolving a command initializes only its presentation once and does not execute', () => {
        const instantiation = store.add(new TestInstantiationService());
        let executed = 0;
        instantiation.stub(ICommandService, {
            executeCommand: () =>
                asPromise(() => {
                    executed++;
                    return undefined;
                })
        });
        instantiation.stub(IContextKeyService, { onDidChangeContext: Event.None, contextMatchesRules: () => true });
        const create = sinon.spy(instantiation, 'createInstance');
        store.add(
            new OnboardingTryoutContribution(
                instantiation,
                upcastPartial<ITextModelService>({ registerTextModelContentProvider: () => toDisposable(() => {}) })
            )
        );
        store.add(
            CommandsRegistry.registerCommand('test.lazyTryout', () => {
                executed++;
            })
        );
        const presentation = onboardingTryoutPresentationRegistry.get('command')!;
        const scenario = {
            id: 'test.lazy',
            trigger: { kind: 'command' as const, commandId: 'test.lazy' },
            presentation: { kind: 'command', payload: { commandId: 'test.lazyTryout' } }
        };
        const availability = [presentation.getAvailability(scenario), presentation.getAvailability(scenario)];
        assert.deepStrictEqual(
            { availability, constructions: create.callCount, executed },
            { availability: [{ kind: 'ready' }, { kind: 'ready' }], constructions: 1, executed: 0 }
        );
    });
});

suite('Copy feature example link', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    let instantiation: TestInstantiationService;
    let scenarios: Map<string, IOnboardingTryoutScenario>;
    let copied: string[];
    let items: readonly IQuickPickItem[];
    let selection: 'first' | 'cancel' | 'remove';

    function register(id: string, title: string): void {
        scenarios.set(id, {
            id,
            trigger: { kind: 'command', commandId: RUN_ONBOARDING_TRYOUT_COMMAND_ID },
            presentation: { kind: 'test', payload: {} },
            tryout: { title, description: 'A local description.' }
        });
    }

    setup(() => {
        instantiation = store.add(new TestInstantiationService());
        scenarios = new Map();
        copied = [];
        items = [];
        selection = 'first';
        register('sample', 'Local Example');
        register('hidden', 'Hidden Example');
        instantiation.stub(IOnboardingTryoutService, {
            getTryouts: () => [...scenarios.values()],
            getTryout: (id) => scenarios.get(id),
            getAvailability: (id) => (id === 'hidden' ? { kind: 'hidden' } : { kind: 'ready' }),
            run: () => assert.fail('Copying a link must not run the example')
        });
        instantiation.stub(IClipboardService, {
            writeText: (text) =>
                asPromise(() => {
                    copied.push(text);
                })
        });
        instantiation.stub(IQuickInputService, {}, 'pick', (choices: readonly IQuickPickItem[]) =>
            asPromise(() => {
                items = choices;
                if (selection === 'remove') {
                    scenarios.delete('sample');
                }
                return selection === 'cancel' ? undefined : choices[0];
            })
        );
    });

    teardown(() => sinon.restore());

    async function copy(): Promise<void> {
        await instantiation.invokeFunction(CommandsRegistry.getCommand('developer.onboarding.copyTryoutLink')!.handler);
    }

    for (const [title, markdown] of [
        ['Local Example', '`try(sample,Local Example)`'],
        ['Compare A, B (Read-Only) & <C>', '`try(sample,Compare A, B (Read-Only) & <C>)`'],
        ['Compare `model` and ``provider``', '```try(sample,Compare `model` and ``provider``)```']
    ]) {
        test(`copies shorthand with the installed title: ${title}`, async () => {
            register('sample', title);
            await copy();
            assert.deepStrictEqual(
                {
                    copied,
                    items: items.map((item) => ({
                        label: item.label,
                        description: item.description,
                        detail: item.detail
                    }))
                },
                { copied: [markdown], items: [{ label: title, description: 'sample', detail: 'A local description.' }] }
            );
        });
    }

    for (const result of ['cancel', 'remove'] as const) {
        test(`does not overwrite the clipboard when selection ends with ${result}`, async () => {
            selection = result;
            await copy();
            assert.deepStrictEqual(copied, []);
        });
    }
});
