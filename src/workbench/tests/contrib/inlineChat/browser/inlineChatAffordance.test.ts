/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { timeout } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { CursorState } from '@vswork/editor/common/cursorCommon.js';
import { CursorChangeReason } from '@vswork/editor/common/cursorEvents.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { instantiateTestCodeEditor, ITestCodeEditor } from '@vswork/editor/tests/browser/testCodeEditor.js';
import { createTextModel } from '@vswork/editor/tests/common/testTextModel.js';
import {
    IConfigurationChangeEvent,
    IConfigurationService
} from '@vswork/platform/configuration/common/configuration.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { InlineChatAffordance } from '../../../../src/contrib/inlineChat/browser/inlineChatAffordance.js';
import { IInlineChatSessionService } from '../../../../src/contrib/inlineChat/browser/inlineChatSessionService.js';
import { InlineChatConfigKeys } from '../../../../src/contrib/inlineChat/common/inlineChat.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

suite('InlineChatAffordance - Telemetry', () => {
    const store = new DisposableStore();
    let editor: ITestCodeEditor;
    let model: ITextModel;
    let instantiationService: TestInstantiationService;
    let configurationService: TestConfigurationService;
    let telemetryEvents: { eventName: string; data: Record<string, unknown> }[];

    setup(() => {
        telemetryEvents = [];

        instantiationService = workbenchInstantiationService(
            {
                configurationService: () =>
                    new TestConfigurationService({ [InlineChatConfigKeys.Affordance]: 'editor' })
            },
            store
        );

        configurationService = instantiationService.get(IConfigurationService) as TestConfigurationService;

        instantiationService.stub(
            ITelemetryService,
            new (class extends mock<ITelemetryService>() {
                override publicLog2(eventName: string, data?: Record<string, unknown>) {
                    telemetryEvents.push({ eventName, data: data ?? {} });
                }
            })()
        );

        instantiationService.stub(
            IInlineChatSessionService,
            new (class extends mock<IInlineChatSessionService>() {
                override readonly onWillStartSession = Event.None;
                override readonly onDidChangeSessions = Event.None;
                override getSessionByTextModel() {
                    return undefined;
                }
                override getSessionBySessionUri() {
                    return undefined;
                }
            })()
        );

        model = store.add(createTextModel('hello world\nfoo bar\nbaz qux'));
        editor = store.add(instantiateTestCodeEditor(instantiationService, model));
    });

    teardown(() => {
        store.clear();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    function setExplicitSelection(sel: Selection): void {
        editor
            .getViewModel()!
            .setCursorStates('test', CursorChangeReason.Explicit, [CursorState.fromModelSelection(sel)]);
    }

    test('shown event includes mode "editor"', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            store.add(instantiationService.createInstance(InlineChatAffordance, editor));

            setExplicitSelection(new Selection(1, 1, 1, 6));
            await timeout(600);

            const shown = telemetryEvents.filter((e) => e.eventName === 'inlineChatAffordance/shown');
            assert.strictEqual(shown.length, 1);
            assert.strictEqual(shown[0].data.mode, 'editor');
            assert.ok(typeof shown[0].data.id === 'string');
            assert.strictEqual(shown[0].data.commandId, '');
        }));

    test('shown event does NOT fire when mode is off', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            void configurationService.setUserConfiguration(InlineChatConfigKeys.Affordance, 'off');
            configurationService.onDidChangeConfigurationEmitter.fire(
                new (class extends mock<IConfigurationChangeEvent>() {
                    override affectsConfiguration(key: string) {
                        return key === InlineChatConfigKeys.Affordance;
                    }
                })()
            );

            store.add(instantiationService.createInstance(InlineChatAffordance, editor));

            setExplicitSelection(new Selection(1, 1, 1, 6));
            await timeout(600);

            assert.strictEqual(telemetryEvents.filter((e) => e.eventName === 'inlineChatAffordance/shown').length, 0);
        }));

    test('shown event does NOT fire for whitespace-only selection', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            model.setValue('   \nhello');

            store.add(instantiationService.createInstance(InlineChatAffordance, editor));

            setExplicitSelection(new Selection(1, 1, 1, 4));
            await timeout(600);

            assert.strictEqual(telemetryEvents.filter((e) => e.eventName === 'inlineChatAffordance/shown').length, 0);
        }));

    test('shown event does NOT fire for empty selection', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            store.add(instantiationService.createInstance(InlineChatAffordance, editor));

            setExplicitSelection(new Selection(1, 1, 1, 1));
            await timeout(600);

            assert.strictEqual(telemetryEvents.filter((e) => e.eventName === 'inlineChatAffordance/shown').length, 0);
        }));

    test('each selection gets a unique affordanceId', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            store.add(instantiationService.createInstance(InlineChatAffordance, editor));

            setExplicitSelection(new Selection(1, 1, 1, 6));
            await timeout(600);

            // Clear selection, then make a new one
            setExplicitSelection(new Selection(2, 1, 2, 1));
            await timeout(100);
            setExplicitSelection(new Selection(2, 1, 2, 4));
            await timeout(600);

            const shown = telemetryEvents.filter((e) => e.eventName === 'inlineChatAffordance/shown');
            assert.strictEqual(shown.length, 2);
            assert.notStrictEqual(shown[0].data.id, shown[1].data.id);
        }));
});
