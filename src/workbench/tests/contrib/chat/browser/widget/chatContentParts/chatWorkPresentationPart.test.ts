/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { parseWorkPresentation, WORK_PRESENTATION_LANGUAGE_ID } from '@vswork/agents/common/workPresentation.js';
import * as dom from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { NullHoverService } from '@vswork/platform/tests/hover/browser/nullHoverService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { IChatWidget, IChatWidgetService } from '../../../../../../src/contrib/chat/browser/chat.js';
import { EditorPool } from '../../../../../../src/contrib/chat/browser/widget/chatContentParts/chatContentCodePools.js';
import { IChatContentPartRenderContext } from '../../../../../../src/contrib/chat/browser/widget/chatContentParts/chatContentParts.js';
import { IChatOutputPartStateCache } from '../../../../../../src/contrib/chat/browser/widget/chatContentParts/chatOutputPartStateCache.js';
import { WorkPresentationAnnotator } from '../../../../../../src/contrib/chat/browser/widget/chatContentParts/workPresentation/chatWorkPresentationAnnotator.js';
import {
    chatWorkPresentationRenderer,
    getWorkPresentationDecision
} from '../../../../../../src/contrib/chat/browser/widget/chatContentParts/workPresentation/chatWorkPresentationPart.js';
import { IChatService } from '../../../../../../src/contrib/chat/common/chatService/chatService.js';
import { IChatModel, IChatRequestModel } from '../../../../../../src/contrib/chat/common/model/chatModel.js';
import { IChatResponseViewModel } from '../../../../../../src/contrib/chat/common/model/chatViewModel.js';

suite('Work presentation renderer', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('describes what the presentation shows, including the default labels and actions of variants', () => {
        assert.deepStrictEqual(
            chatWorkPresentationRenderer
                .describe(
                    JSON.stringify({
                        title: 'Two toolbar designs',
                        solution: 'Built both.',
                        variants: [
                            {
                                id: 'A',
                                title: 'Inline',
                                media: [{ type: 'image', path: 'file:///tmp/a.png', caption: 'Inline toolbar' }],
                                action: { label: 'Use Inline', prompt: 'Use A.' }
                            },
                            { id: 'B', title: 'Floating', summary: 'Takes less room.' }
                        ]
                    })
                )
                ?.split('\n'),
            [
                'Two toolbar designs',
                'Change: Built both.',
                'Option A: Inline',
                '- Screenshot (image): Inline toolbar',
                'Option B: Floating. Takes less room.',
                'Actions: Use Inline, Use B'
            ]
        );
    });

    test(`takes the decision from the user's next request, skipping system notifications`, () => {
        const { presentation } = parseWorkPresentation(
            JSON.stringify({
                title: 'T',
                solution: 'S',
                actions: [{ label: 'Create PR', prompt: 'Create a pull request.' }]
            })
        );
        const request = (id: string, text: string, isSystemInitiated?: boolean) =>
            upcastPartial<IChatRequestModel>({ id, message: { text, parts: [] }, isSystemInitiated });
        const decide = (...later: IChatRequestModel[]) =>
            getWorkPresentationDecision(
                upcastPartial<IChatModel>({ getRequests: () => [request('presented', 'Fix it'), ...later] }),
                'presented',
                presentation!
            );
        assert.deepStrictEqual(
            {
                none: decide(),
                onlyNotification: decide(request('note', 'The pull request checks failed.', true)),
                actionAfterNotification: decide(
                    request('note', 'The pull request checks failed.', true),
                    request('reply', 'Create a pull request.')
                ),
                reply: decide(request('reply', 'Make it blue.'))
            },
            {
                none: undefined,
                onlyNotification: undefined,
                actionAfterNotification: { kind: 'action', actionIndex: 0, label: 'Create PR' },
                reply: { kind: 'reply', text: 'Make it blue.' }
            }
        );
    });

    test('keeps the actions available after the user decided, and marks only the chosen one when labels repeat', () => {
        const source = JSON.stringify({
            title: 'T',
            solution: 'S',
            actions: [
                { label: 'Create PR', prompt: 'Create a pull request in vscode.' },
                { label: 'Create PR', prompt: 'Create a pull request in vscode-docs.' }
            ]
        });
        const request = (id: string, text: string) =>
            upcastPartial<IChatRequestModel>({ id, message: { text, parts: [] } });
        const requests = [request('presented', 'Fix it'), request('next', 'Create a pull request in vscode-docs.')];
        const sent: (string | undefined)[] = [];
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(IChatService, {
            getSession: () => upcastPartial<IChatModel>({ getRequests: () => requests, onDidChange: Event.None })
        });
        instantiationService.stub(IChatWidgetService, {
            getWidgetBySessionResource: () =>
                upcastPartial<IChatWidget>({
                    acceptInput: (query) =>
                        asPromise(() => {
                            sent.push(query);
                            return undefined;
                        })
                })
        });
        instantiationService.stub(IChatOutputPartStateCache, { get: () => undefined, set: () => {} });
        instantiationService.stub(IContextMenuService, {});
        instantiationService.stub(IOpenerService, {});
        instantiationService.stub(ILayoutService, {});
        instantiationService.stub(IHoverService, NullHoverService);
        instantiationService.stub(IFileService, {});
        const element = upcastPartial<IChatResponseViewModel>({
            id: 'response',
            requestId: 'presented',
            setVote: () => {}
        });
        const part = store.add(
            chatWorkPresentationRenderer.createPart(
                instantiationService,
                {
                    codeBlockIndex: 0,
                    element,
                    text: source,
                    languageId: WORK_PRESENTATION_LANGUAGE_ID,
                    chatSessionResource: URI.parse('test-session:/1')
                },
                upcastPartial<IChatContentPartRenderContext>({ currentWidth: observableValue('currentWidth', 400) }),
                upcastPartial<EditorPool>({}),
                () => {}
            )
        );

        const buttons = [...part.element.querySelectorAll<HTMLElement>('.chat-wp-actions .monaco-button')];
        buttons.at(0)?.click();
        assert.deepStrictEqual(
            {
                buttons: buttons.map((button) => ({
                    label: button.textContent,
                    enabled: !button.classList.contains('disabled'),
                    checkMark: !!button.querySelector('.codicon-check'),
                    description: button.getAttribute('aria-description')
                })),
                decision: part.element.querySelector('.chat-wp-decision')?.textContent,
                sent
            },
            {
                buttons: [
                    { label: 'Create PR', enabled: true, checkMark: false, description: null },
                    { label: 'Create PR', enabled: true, checkMark: true, description: 'You chose this action' }
                ],
                decision: 'You chose "Create PR"',
                sent: ['Create a pull request in vscode.']
            }
        );
    });
});

suite('Work presentation annotator', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('restores focus when cancelled, but leaves it to whoever handles the submission', async () => {
        const container = mainWindow.document.body.appendChild(dom.$('div'));
        store.add(toDisposable(() => container.remove()));
        const opener = dom.append(container, dom.$<HTMLButtonElement>('button'));
        const input = dom.append(container, dom.$<HTMLInputElement>('input'));
        const source = { label: 'Frame', image: dom.$<HTMLCanvasElement>('canvas'), width: 4, height: 3 };
        const clickButton = (label: string) =>
            [...container.querySelectorAll<HTMLElement>('.chat-wp-annotator-buttons .monaco-button')]
                .find((button) => button.textContent === label)
                ?.click();

        opener.focus();
        store.add(new WorkPresentationAnnotator(source, container, opener, NullHoverService));
        clickButton('Cancel');
        const focusAfterCancel = mainWindow.document.activeElement === opener;

        opener.focus();
        const annotator = store.add(new WorkPresentationAnnotator(source, container, opener, NullHoverService));
        store.add(annotator.onDidSubmit(() => input.focus()));
        const closed = Event.toPromise(annotator.onDidClose);
        clickButton('Add to Chat');
        await closed;

        assert.deepStrictEqual(
            { focusAfterCancel, focusAfterSubmit: mainWindow.document.activeElement === input },
            { focusAfterCancel: true, focusAfterSubmit: true }
        );
    });
});
