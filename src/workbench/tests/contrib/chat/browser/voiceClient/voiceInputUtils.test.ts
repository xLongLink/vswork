/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';

import { IChatWidget } from '../../../../../src/contrib/chat/browser/chat.js';
import {
    acceptVoiceInput,
    combineVoiceInput,
    retargetVoiceToInput
} from '../../../../../src/contrib/chat/browser/voiceClient/voiceInputUtils.js';
import { IVoiceSessionController } from '../../../../../src/contrib/chat/browser/voiceClient/voiceSessionController.js';
import { ChatRequestQueueKind } from '../../../../../src/contrib/chat/common/chatService/chatService.js';
import { IChatModel } from '../../../../../src/contrib/chat/common/model/chatModel.js';

suite('retargetVoiceToInput', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('an unavailable explicit input cannot capture in the ambient chat or its placeholder model', async () => {
        const calls: string[] = [];
        const widget = upcastPartial<IChatWidget>({ resolveVoiceTarget: () => undefined });
        const commandService = upcastPartial<ICommandService>({
            executeCommand: <T>(): Promise<T> =>
                asPromise(() => {
                    calls.push('ambient');
                    return 'vscode-chat:/focused' as T;
                })
        });
        const controller = upcastPartial<IVoiceSessionController>({
            setTargetSession: () => calls.push('target'),
            setDraftTarget: () => calls.push('draft')
        });
        assert.deepStrictEqual(
            { result: await retargetVoiceToInput(widget, commandService, controller), calls },
            { result: false, calls: [] }
        );
    });
});

suite('combineVoiceInput', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('keeps typed input and appends the transcript', () => {
        assert.deepStrictEqual(
            [
                combineVoiceInput('', 'hello world'),
                combineVoiceInput('please', 'run the tests'),
                combineVoiceInput('please ', 'run the tests'),
                combineVoiceInput('please\n', 'run the tests'),
                combineVoiceInput('draft', '')
            ],
            ['hello world', 'please run the tests', 'please run the tests', 'please\nrun the tests', 'draft']
        );
    });
});

suite('acceptVoiceInput', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    for (const inProgress of [false, true]) {
        test(`preserves typed input, focus and voice-progress options and ${inProgress ? 'steers an active request' : 'sends normally when idle'}`, async () => {
            const sent: { text: string | undefined; options: Parameters<IChatWidget['acceptInput']>[1] }[] = [];
            const widget = new (class extends mock<IChatWidget>() {
                override readonly viewModel = new (class extends mock<NonNullable<IChatWidget['viewModel']>>() {
                    override readonly model = new (class extends mock<IChatModel>() {
                        override readonly requestInProgress = constObservable(inProgress);
                    })();
                })();
                override getInput(): string {
                    return 'Typed draft';
                }
                override acceptInput(text?: string, options?: Parameters<IChatWidget['acceptInput']>[1]) {
                    return asPromise(() => {
                        sent.push({ text, options });
                        return undefined;
                    });
                }
            })();
            await acceptVoiceInput(widget, 'spoken request', true);
            assert.deepStrictEqual(sent, [
                {
                    text: 'Typed draft spoken request',
                    options: {
                        preserveFocus: true,
                        isVoiceModeInput: true,
                        ...(inProgress ? { queue: ChatRequestQueueKind.Steering } : {})
                    }
                }
            ]);
        });
    }

    for (const hasModel of [false, true]) {
        test(`submits normally when ${hasModel ? 'request progress' : 'the model'} is unavailable`, async () => {
            const sent: { text: string | undefined; options: Parameters<IChatWidget['acceptInput']>[1] }[] = [];
            const widget = new (class extends mock<IChatWidget>() {
                override readonly viewModel = upcastPartial<NonNullable<IChatWidget['viewModel']>>({
                    ...(hasModel ? { model: upcastPartial<IChatModel>({}) } : {})
                });
                override getInput(): string {
                    return 'Typed draft';
                }
                override acceptInput(text?: string, options?: Parameters<IChatWidget['acceptInput']>[1]) {
                    return asPromise(() => {
                        sent.push({ text, options });
                        return undefined;
                    });
                }
            })();
            await acceptVoiceInput(widget, 'spoken request', true);
            assert.deepStrictEqual(sent, [
                { text: 'Typed draft spoken request', options: { preserveFocus: true, isVoiceModeInput: true } }
            ]);
        });
    }

    test('rejects input when the widget has no view model', () => {
        const widget = new (class extends mock<IChatWidget>() {})();
        assert.strictEqual(acceptVoiceInput(widget, 'spoken request', true), false);
    });

    test('populates an edited request for review rather than submitting it', async () => {
        const populated: { text: string; transient: boolean }[] = [];
        const widget = new (class extends mock<IChatWidget>() {
            override readonly viewModel = new (class extends mock<NonNullable<IChatWidget['viewModel']>>() {
                override readonly editing = new (class extends mock<
                    NonNullable<NonNullable<IChatWidget['viewModel']>['editing']>
                >() {})();
            })();
            override readonly input = new (class extends mock<IChatWidget['input']>() {
                override setValue(text: string, transient: boolean): void {
                    populated.push({ text, transient });
                }
            })();
        })();
        const accepted = await acceptVoiceInput(widget, 'replacement', false);
        assert.deepStrictEqual(
            {
                accepted,
                populated,
                empty: acceptVoiceInput(widget, '', false),
                missing: acceptVoiceInput(undefined, 'spoken', false)
            },
            { accepted: false, populated: [{ text: 'replacement', transient: false }], empty: false, missing: false }
        );
    });
});
