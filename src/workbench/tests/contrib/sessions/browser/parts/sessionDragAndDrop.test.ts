/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DataTransfers } from '@vswork/core/browser/dnd.js';
import { $ } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise, timeout } from '@vswork/core/common/async.js';
import { Emitter } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastDeepPartial, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { clearChatReferenceDragData, LocalSelectionTransfer } from '@vswork/platform/dnd/browser/dnd.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { ISharedWebContentExtractorService } from '@vswork/platform/webContentExtractor/common/webContentExtractor.js';

import { DraggedEditorIdentifier } from '../../../../../src/browser/dnd.js';
import { IEditorGroupsView, IEditorGroupView } from '../../../../../src/browser/parts/editor/editor.js';
import { EditorDropTarget } from '../../../../../src/browser/parts/editor/editorDropTarget.js';
import { GroupIdentifier } from '../../../../../src/common/editor.js';
import { EditorInput } from '../../../../../src/common/editor/editorInput.js';
import { IChatAttachmentResolveService } from '../../../../../src/contrib/chat/browser/attachments/chatAttachmentResolveService.js';
import { IChatWidget } from '../../../../../src/contrib/chat/browser/chat.js';
import { ChatDragAndDrop } from '../../../../../src/contrib/chat/browser/widget/chatDragAndDrop.js';
import { IChatRequestVariableEntry } from '../../../../../src/contrib/chat/common/attachments/chatVariableEntries.js';
import { IChatModel } from '../../../../../src/contrib/chat/common/model/chatModel.js';
import {
    DraggedSessionIdentifier,
    fillChatReferenceDragData,
    fillSessionChatDragData,
    fillSessionDataTransfer,
    getSessionChatDragData,
    isSessionChatDrag
} from '../../../../../src/contrib/sessions/browser/dnd.js';
import { ChatGroupDropTarget } from '../../../../../src/contrib/sessions/browser/parts/chatGroupDropTarget.js';
import { SessionChatDropTarget } from '../../../../../src/contrib/sessions/browser/parts/sessionChatDropTarget.js';
import { SessionDropTarget } from '../../../../../src/contrib/sessions/browser/parts/sessionDropTarget.js';
import { ISessionsService, SessionGridDirection } from '../../../../../src/contrib/sessions/browser/sessionsService.js';
import {
    ISessionChange,
    ISessionsManagementService
} from '../../../../../src/contrib/sessions/common/sessionsManagement.js';
import { IEditorGroup, IEditorGroupsService } from '../../../../../src/services/editor/common/editorGroupsService.js';
import { IExtensionService } from '../../../../../src/services/extensions/common/extensions.js';
import { ISessionGridPane, SessionGridPaneKind } from '../../../../../src/services/sessions/browser/sessionGridPane.js';
import { IChat, ISession, SessionStatus } from '../../../../../src/services/sessions/common/session.js';
import { workbenchInstantiationService } from '../../../../browser/workbenchTestServices.js';
import '../../../../../src/contrib/chat/browser/widget/media/chat.css';

suite('Sessions - Chat Reference Drop Priority', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    const targetResource = URI.parse('agent-host-copilotcli:/target');
    const sourceResource = URI.parse('agent-host-copilotcli:/source');
    const backendResource = URI.parse('copilotcli-chat://backend/source');

    /** A session view whose chat widget has an input at its bottom, under a placement target for the given scope. */
    function setup(scope: 'session' | 'chatGroup') {
        const services = workbenchInstantiationService(undefined, store);
        const moves: string[] = [];
        services.stub(
            ISessionsService,
            new (class extends mock<ISessionsService>() {
                override moveChatToGrid(): Promise<void> {
                    return asPromise(() => {
                        moves.push('session');
                    });
                }
            })()
        );
        services.stub(ISessionsManagementService, new (class extends mock<ISessionsManagementService>() {})());
        services.stub(IExtensionService, new (class extends mock<IExtensionService>() {})());
        services.stub(
            ISharedWebContentExtractorService,
            new (class extends mock<ISharedWebContentExtractorService>() {})()
        );
        services.stub(IChatAttachmentResolveService, new (class extends mock<IChatAttachmentResolveService>() {})());
        const container = $('.session-view');
        // The size of the body type, which the window sets, and a chat type size, which the chat sets from `chat.fontSize`, that differ
        container.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px;--vscode-fontSize-body1:13px;';
        const group = $('.chat-group-view');
        group.style.cssText = 'position:relative;width:100%;height:100%;';
        const widget = $('.interactive-session');
        widget.style.cssText = 'position:relative;width:100%;height:100%;font-size:20px;';
        const transcript = $('.test-transcript', undefined, 'Transcript');
        transcript.style.height = '180px';
        const input = $('.test-chat-input');
        input.style.cssText =
            'position:absolute;left:20px;bottom:20px;width:360px;height:80px;border-radius:0 0 8px 8px;';
        const inputContent = $('span', undefined, 'Input');
        input.appendChild(inputContent);
        widget.append(transcript, input);
        group.appendChild(widget);
        container.appendChild(group);
        document.body.appendChild(container);
        store.add(toDisposable(() => container.remove()));
        store.add(toDisposable(clearChatReferenceDragData));
        const attachments: IChatRequestVariableEntry[] = [];
        const inputDnd = store.add(
            services.createInstance(
                ChatDragAndDrop,
                () =>
                    upcastDeepPartial<IChatWidget>({
                        viewModel: { model: upcastPartial<IChatModel>({ sessionResource: targetResource }) }
                    }),
                { attachments, addAttachments: (entries) => attachments.push(...entries) },
                { overlayBackground: '', listForeground: '', listBackground: '' }
            )
        );
        inputDnd.addOverlay(widget, widget, input);
        if (scope === 'session') {
            store.add(
                services.createInstance(SessionDropTarget, container, {
                    findTargetView: () => ({ sessionId: 'target', gridSlotId: 'target-slot', element: container })
                })
            );
        } else {
            store.add(
                services.createInstance(ChatGroupDropTarget, group, {
                    isChatDrag: (event) => isSessionChatDrag(event, 'target'),
                    getChatDragData: getSessionChatDragData,
                    findTargetGroup: () => ({ id: 1, element: group }),
                    onChatDrop: () => moves.push('chatGroup')
                })
            );
        }
        const overlayId =
            scope === 'session'
                ? '#monaco-workbench-session-drop-overlay'
                : '#monaco-workbench-chat-group-drop-overlay';
        const inputBounds = input.getBoundingClientRect();
        const inputPoint = {
            clientX: inputBounds.left + inputBounds.width / 2,
            clientY: inputBounds.top + inputBounds.height / 2
        };
        const transcriptBounds = transcript.getBoundingClientRect();
        const transcriptPoint = { clientX: transcriptBounds.left + 10, clientY: transcriptBounds.top + 80 };
        /** A drag of a chat, of the source session or of the target session as `scope` drags, that references `clientResource`. */
        const drag = (clientResource: URI) => {
            const event = new DragEvent('dragstart', { dataTransfer: new DataTransfer() });
            fillSessionChatDragData(event, scope === 'session' ? 'source' : 'target', clientResource);
            fillChatReferenceDragData(event, backendResource, clientResource, 'Source Chat');
            return event.dataTransfer!;
        };
        const dispatch = (
            element: HTMLElement,
            type: string,
            dataTransfer: DataTransfer,
            init: DragEventInit = inputPoint
        ) => element.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, ...init }));
        return {
            container,
            widget,
            transcript,
            input,
            inputContent,
            inputDnd,
            attachments,
            moves,
            overlayId,
            inputPoint,
            transcriptPoint,
            drag,
            dispatch
        };
    }

    for (const scope of ['session', 'chatGroup'] as const) {
        test(`${scope} placement handles a session dragged over a chat input`, async () => {
            const { container, inputContent, attachments, moves, overlayId, drag, dispatch } = setup(scope);
            const dataTransfer = drag(sourceResource);
            dispatch(inputContent, 'dragenter', dataTransfer);
            const placementOverlay = container.querySelector<HTMLElement>(overlayId);
            assert.ok(placementOverlay);
            const inputHints = placementOverlay.querySelectorAll('.input-drop-target-hint').length;
            dispatch(placementOverlay, 'dragover', dataTransfer);
            dispatch(placementOverlay, 'drop', dataTransfer);
            await timeout(0);
            assert.deepStrictEqual(
                { inputHints, moves, attachments },
                { inputHints: 0, moves: [scope], attachments: [] }
            );
        });
    }
});

suite('Sessions - Inbox Composer Drop Priority', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const enterThroughBackground of [false, true]) {
        for (const titleHeight of [0, 30]) {
            test(`attaches an image without opening an editor (background: ${enterThroughBackground}, title height: ${titleHeight})`, async () => {
                const services = workbenchInstantiationService(undefined, store);
                const attachments: IChatRequestVariableEntry[] = [];
                const image: IChatRequestVariableEntry = {
                    kind: 'image',
                    id: 'screenshot',
                    name: 'Screenshot.png',
                    value: new Uint8Array([1]),
                    mimeType: 'image/png'
                };
                services.stub(
                    IExtensionService,
                    new (class extends mock<IExtensionService>() {
                        override readonly extensions = [
                            upcastPartial<IExtensionDescription>({ enabledApiProposals: ['chatReferenceBinaryData'] })
                        ];
                    })()
                );
                services.stub(
                    ISharedWebContentExtractorService,
                    new (class extends mock<ISharedWebContentExtractorService>() {})()
                );
                services.stub(
                    IChatAttachmentResolveService,
                    new (class extends mock<IChatAttachmentResolveService>() {
                        override resolveEditorAttachContext() {
                            return Promise.resolve(image);
                        }
                    })()
                );
                const container = $('.test-editor-part');
                container.style.cssText = 'position:fixed;left:40px;top:40px;width:400px;height:300px;';
                const group = $('.test-editor-group');
                group.style.cssText = 'position:relative;width:100%;height:100%;';
                const background = $('.test-inbox-content', undefined, 'Inbox');
                background.style.height = '180px';
                const input = $('.test-inbox-composer');
                input.style.cssText = 'position:absolute;left:20px;bottom:20px;width:360px;height:80px;';
                const inputContent = $('span', undefined, 'Input');
                input.appendChild(inputContent);
                group.append(background, input);
                container.appendChild(group);
                document.body.appendChild(container);
                store.add(toDisposable(() => container.remove()));

                const groupsView = upcastDeepPartial<IEditorGroupsView>({
                    partOptions: { allowDropIntoGroup: true, showTabs: titleHeight ? 'multiple' : 'none' }
                });
                const groupView = upcastPartial<IEditorGroupView>({
                    element: group,
                    groupsView,
                    isEmpty: false,
                    titleHeight: { offset: titleHeight, total: titleHeight }
                });
                services.stub(
                    IEditorGroupsService,
                    new (class extends mock<IEditorGroupsService>() {
                        override get groups() {
                            return [groupView];
                        }
                    })()
                );
                store.add(
                    services.createInstance(EditorDropTarget, groupsView, container, { supportsSplitting: false })
                );
                const inputDnd = store.add(
                    services.createInstance(
                        ChatDragAndDrop,
                        () => undefined,
                        { attachments, addAttachments: (entries) => attachments.push(...entries) },
                        { overlayBackground: '', listForeground: '', listBackground: '' }
                    )
                );
                inputDnd.addOverlay(input, input);

                const dataTransfer = new DataTransfer();
                dataTransfer.setData(DataTransfers.RESOURCES, JSON.stringify([URI.file('/Screenshot.png').toString()]));
                dataTransfer.items.add(new File(['image'], 'Screenshot.png', { type: 'image/png' }));
                const bounds = input.getBoundingClientRect();
                const inputPoint = { clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2 };
                const dispatch = (element: HTMLElement, type: string, point?: { clientX: number; clientY: number }) =>
                    element.dispatchEvent(
                        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, ...point })
                    );
                if (enterThroughBackground) {
                    dispatch(background, 'dragenter');
                    const editorOverlay = group.querySelector<HTMLElement>('#monaco-workbench-editor-drop-overlay');
                    assert.ok(editorOverlay, 'editor placement is still available outside the input');
                    // The placement covers the input until the drag moves over it
                    dispatch(editorOverlay, 'dragover', inputPoint);
                }
                const hit = document.elementFromPoint(inputPoint.clientX, inputPoint.clientY);
                const inputReceivesPointer = !!hit && input.contains(hit);
                dispatch(inputContent, 'dragenter');
                const editorOverlayIntercepted = !!group.querySelector('#monaco-workbench-editor-drop-overlay');
                dispatch(inputContent, 'dragover');
                dispatch(inputContent, 'drop');
                await timeout(0);
                dispatch(background, 'dragenter');
                const backgroundReceivesPlacement = !!group.querySelector('#monaco-workbench-editor-drop-overlay');
                dispatch(background, 'dragend');
                assert.deepStrictEqual(
                    {
                        inputReceivesPointer,
                        editorOverlayIntercepted,
                        backgroundReceivesPlacement,
                        attachments: attachments.map((entry) => ({ kind: entry.kind, name: entry.name })),
                        overlayRemoved: !group.querySelector('#monaco-workbench-editor-drop-overlay'),
                        draggedOver: container.classList.contains('dragged-over')
                    },
                    {
                        inputReceivesPointer: true,
                        editorOverlayIntercepted: false,
                        backgroundReceivesPlacement: true,
                        attachments: [{ kind: 'image', name: 'Screenshot.png' }],
                        overlayRemoved: true,
                        draggedOver: false
                    }
                );
            });
        }
    }
});

suite('Chat Editor Drop Feedback', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('while the key to drop into the editor lets the drag through, the chat shows its feedback on the input, as with the drag over it', () => {
        const services = workbenchInstantiationService(undefined, store);
        services.stub(IConfigurationService, new TestConfigurationService({ 'editor.dropIntoEditor.enabled': true }));
        services.stub(IExtensionService, new (class extends mock<IExtensionService>() {})());
        services.stub(
            ISharedWebContentExtractorService,
            new (class extends mock<ISharedWebContentExtractorService>() {})()
        );
        services.stub(IChatAttachmentResolveService, new (class extends mock<IChatAttachmentResolveService>() {})());

        // An editor area with a chat editor, whose chat widget takes drags anywhere, and has an input at its bottom
        const container = $('.test-editor-part');
        container.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px;';
        const widget = $('.interactive-session');
        widget.style.cssText = 'position:relative;width:100%;height:100%;';
        const transcript = $('.test-transcript', undefined, 'Transcript');
        transcript.style.height = '180px';
        const input = $('.test-chat-input');
        input.style.cssText = 'position:absolute;left:20px;bottom:20px;width:360px;height:80px;';
        widget.append(transcript, input);
        container.appendChild(widget);
        document.body.appendChild(container);
        store.add(toDisposable(() => container.remove()));
        store.add(
            services.createInstance(
                EditorDropTarget,
                upcastDeepPartial<IEditorGroupsView>({ partOptions: { allowDropIntoGroup: true } }),
                container,
                {}
            )
        );
        const inputDnd = store.add(
            services.createInstance(
                ChatDragAndDrop,
                () => undefined,
                { attachments: [], addAttachments: () => {} },
                { overlayBackground: '', listForeground: '', listBackground: '' }
            )
        );
        inputDnd.addOverlay(widget, widget, input);

        const dataTransfer = new DataTransfer();
        dataTransfer.setData(DataTransfers.RESOURCES, JSON.stringify([URI.file('/README.md').toString()]));
        const bounds = transcript.getBoundingClientRect();
        const dispatch = (type: string, shiftKey: boolean) =>
            transcript.dispatchEvent(
                new DragEvent(type, {
                    bubbles: true,
                    cancelable: true,
                    dataTransfer,
                    clientX: bounds.left + 10,
                    clientY: bounds.top + 80,
                    shiftKey
                })
            );
        const dragOverTranscript = (shiftKey: boolean) => {
            dispatch('dragover', shiftKey);
            const overlay = widget.querySelector<HTMLElement>('.chat-dnd-overlay')!;
            return {
                visible: overlay.classList.contains('visible'),
                top: overlay.style.top,
                left: overlay.style.left,
                width: overlay.style.width,
                height: overlay.style.height
            };
        };

        dispatch('dragenter', true);
        const notLetThrough = dragOverTranscript(false);
        const held = dragOverTranscript(true);
        const released = dragOverTranscript(false);
        dispatch('dragleave', false);
        const nextDrag = dragOverTranscript(false);

        const overInput = { visible: true, top: '200px', left: '20px', width: '360px', height: '80px' };
        const overChat = { visible: true, top: '', left: '', width: '', height: '' };
        assert.deepStrictEqual(
            { notLetThrough, held, released, nextDrag },
            {
                // A drag that reaches the chat otherwise, such as one that the editor area does not take, shows over the whole chat
                notLetThrough: overChat,
                // The input takes the drag let through, also once the key is released, until the drag leaves
                held: overInput,
                released: overInput,
                nextDrag: overChat
            }
        );
    });
});

suite('Sessions - Session Drop Zones', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    /**
     * Drags the sessions `dragged` over a 400x300 view of the session `target`, and drops them at `x`, `y`. The grid shows
     * the sessions `inGrid` in slots of their own, the target's included when it is listed, and those of them in `drafts` as drafts.
     */
    function dropAt(
        dragged: readonly string[],
        x: number,
        y: number,
        inGrid: readonly string[] = [],
        drafts: readonly string[] = []
    ) {
        const services = workbenchInstantiationService(undefined, store);
        const opened: string[] = [];
        const slotPanes = inGrid.map((id) =>
            upcastPartial<ISessionGridPane>({
                id: `${id}-slot`,
                kind: SessionGridPaneKind.Slot,
                session: constObservable(
                    upcastPartial<ISession>({
                        sessionId: id,
                        status: constObservable(drafts.includes(id) ? SessionStatus.Untitled : SessionStatus.Completed)
                    })
                )
            })
        );
        services.stub(
            ISessionsService,
            new (class extends mock<ISessionsService>() {
                override readonly slotPanes: ISessionsService['slotPanes'] = constObservable(slotPanes);
                override openSessionInSlot(session: ISession, targetSessionId: string | undefined): Promise<void> {
                    return asPromise(() => {
                        opened.push(`${session.sessionId} in ${targetSessionId}`);
                    });
                }
                override openSessionsAt(
                    sessions: readonly ISession[],
                    referenceSessionId: string | undefined,
                    direction: SessionGridDirection
                ): Promise<void> {
                    return asPromise(() => {
                        opened.push(
                            `${sessions.map((session) => session.sessionId).join(',')} ${direction} of ${referenceSessionId}`
                        );
                    });
                }
                override swapPanes(first: ISessionGridPane, second: ISessionGridPane): void {
                    opened.push(`${first.session.get()?.sessionId} swaps with ${second.session.get()?.sessionId}`);
                }
                override focusActiveSession(): void {
                    opened.push('focus');
                }
            })()
        );
        services.stub(
            ISessionsManagementService,
            new (class extends mock<ISessionsManagementService>() {
                override getSession(resource: URI): ISession {
                    return upcastPartial<ISession>({ sessionId: resource.path.slice(1), resource });
                }
            })()
        );
        const container = $('.session-view');
        container.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px;';
        document.body.appendChild(container);
        store.add(toDisposable(() => container.remove()));
        store.add(
            services.createInstance(SessionDropTarget, container, {
                findTargetView: () => ({ sessionId: 'target', gridSlotId: 'target-slot', element: container })
            })
        );
        const transfer = LocalSelectionTransfer.getInstance<DraggedSessionIdentifier>();
        transfer.setData(
            dragged.map((id) => new DraggedSessionIdentifier(id, URI.parse(`test-session:/${id}`))),
            DraggedSessionIdentifier.prototype
        );
        store.add(toDisposable(() => transfer.clearData(DraggedSessionIdentifier.prototype)));

        const init: DragEventInit = {
            bubbles: true,
            cancelable: true,
            dataTransfer: new DataTransfer(),
            clientX: x,
            clientY: y
        };
        container.dispatchEvent(new DragEvent('dragenter', init));
        const overlay = container.querySelector<HTMLElement>('#monaco-workbench-session-drop-overlay')!;
        overlay.dispatchEvent(new DragEvent('dragover', init));
        const indicator = overlay.querySelector<HTMLElement>('.session-drop-overlay-indicator')!;
        const shown = {
            left: indicator.style.left,
            top: indicator.style.top,
            width: indicator.style.width,
            height: indicator.style.height
        };
        overlay.dispatchEvent(new DragEvent('drop', init));
        return { shown, opened };
    }

    test('one session dropped in the middle of a view opens in it, in place of what it shows, or swaps places with it when another slot shows it, a draft too; near an edge it opens beside it; several only open beside it', () => {
        const whole = { left: '0px', top: '0px', width: '100%', height: '100%' };
        const leftHalf = { left: '0px', top: '0px', width: '50%', height: '100%' };
        assert.deepStrictEqual(
            {
                middle: dropAt(['dragged'], 200, 150),
                nearEdge: dropAt(['dragged'], 60, 150),
                several: dropAt(['a', 'b'], 200, 150),
                shownMiddle: dropAt(['dragged'], 200, 150, ['dragged', 'target']),
                shownNearEdge: dropAt(['dragged'], 60, 150, ['dragged', 'target']),
                draftMiddle: dropAt(['dragged'], 200, 150, ['dragged', 'target'], ['dragged']),
                targetOnlyMiddle: dropAt(['dragged'], 200, 150, ['target'])
            },
            {
                middle: { shown: whole, opened: ['dragged in target'] },
                nearEdge: { shown: leftHalf, opened: ['dragged left of target'] },
                several: { shown: leftHalf, opened: ['a,b left of target'] },
                shownMiddle: { shown: whole, opened: ['dragged swaps with target', 'focus'] },
                shownNearEdge: { shown: leftHalf, opened: ['dragged left of target'] },
                draftMiddle: { shown: whole, opened: ['dragged swaps with target', 'focus'] },
                targetOnlyMiddle: { shown: whole, opened: ['dragged in target'] }
            }
        );
    });
});

suite('Sessions - Session Chat Drop Target', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('a session dropped on a chat opens its chat where the delegate says, and the session of the chat shown is not offered; nor is a chat whose editor moves within the window, such as one dragged by its header, which the editor part moves', () => {
        const services = workbenchInstantiationService(undefined, store);
        // Group 1 shows in the window of the chat, group 2 in another
        services.stub(
            IEditorGroupsService,
            new (class extends mock<IEditorGroupsService>() {
                override getGroup(group: GroupIdentifier) {
                    return upcastPartial<IEditorGroup>({
                        id: group,
                        windowId: group === 1 ? mainWindow.vscodeWindowId : mainWindow.vscodeWindowId + 1
                    });
                }
            })()
        );
        services.stub(
            ISessionsManagementService,
            new (class extends mock<ISessionsManagementService>() {
                override getSession(resource: URI): ISession {
                    const chat = upcastPartial<IChat>({
                        resource: URI.parse(`test-chat:${resource.path}`),
                        isArchived: constObservable(false)
                    });
                    return upcastPartial<ISession>({
                        sessionId: resource.path.slice(1),
                        resource,
                        loading: constObservable(false),
                        chats: constObservable([chat]),
                        mainChat: constObservable(chat)
                    });
                }
                override getSessionForChatResource(resource: URI) {
                    const session = this.getSession(URI.parse(`test-session:${resource.path}`));
                    return { session, chat: session.mainChat.get() };
                }
            })()
        );
        const element = $('.test-chat');
        element.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px;';
        document.body.appendChild(element);
        store.add(toDisposable(() => element.remove()));
        const opened: string[] = [];
        store.add(
            services.createInstance(SessionChatDropTarget, element, {
                chat: () => URI.parse('test-chat:/shown'),
                open: (chats) => opened.push(...chats.map((chat) => chat.toString()))
            })
        );
        const transfer = LocalSelectionTransfer.getInstance<DraggedSessionIdentifier>();
        store.add(toDisposable(() => transfer.clearData(DraggedSessionIdentifier.prototype)));
        const editorTransfer = LocalSelectionTransfer.getInstance<DraggedEditorIdentifier>();
        store.add(toDisposable(() => editorTransfer.clearData(DraggedEditorIdentifier.prototype)));
        const dropSession = (id: string, editorGroup?: GroupIdentifier) => {
            const init: DragEventInit = {
                bubbles: true,
                cancelable: true,
                dataTransfer: new DataTransfer(),
                clientX: 200,
                clientY: 150
            };
            if (editorGroup === undefined) {
                transfer.setData(
                    [new DraggedSessionIdentifier(id, URI.parse(`test-session:/${id}`))],
                    DraggedSessionIdentifier.prototype
                );
            } else {
                // A chat dragged by its header, which drags its editor in the group too
                editorTransfer.setData(
                    [new DraggedEditorIdentifier({ editor: upcastPartial<EditorInput>({}), groupId: editorGroup })],
                    DraggedEditorIdentifier.prototype
                );
                fillSessionChatDragData(
                    new DragEvent('dragstart', { dataTransfer: init.dataTransfer }),
                    id,
                    URI.parse(`test-chat:/${id}`)
                );
            }
            element.dispatchEvent(new DragEvent('dragenter', init));
            const overlay = element.querySelector<HTMLElement>('.session-chat-drop-overlay');
            overlay?.dispatchEvent(new DragEvent('drop', init));
            return !!overlay;
        };
        assert.deepStrictEqual(
            {
                other: dropSession('other'),
                shown: dropSession('shown'),
                headerOfWindow: dropSession('header', 1),
                fromOtherWindow: dropSession('moved', 2),
                opened
            },
            {
                other: true,
                shown: false,
                headerOfWindow: false,
                fromOtherWindow: true,
                opened: ['test-chat:/other', 'test-chat:/moved']
            }
        );
    });

    test('a session of another window that the window does not know yet as it drops, such as while its sessions are released, opens once it is known: the drag and the drop hold the sessions until then', async () => {
        const services = workbenchInstantiationService(undefined, store);
        const changed = store.add(new Emitter<readonly ISessionChange[]>());
        let known = false;
        const chat = upcastPartial<IChat>({
            resource: URI.parse('test-chat:/dragged'),
            isArchived: constObservable(false)
        });
        const session = upcastPartial<ISession>({
            sessionId: 'dragged',
            resource: URI.parse('test-session:/dragged'),
            loading: constObservable(false),
            chats: constObservable([chat]),
            mainChat: constObservable(chat)
        });
        services.stub(
            ISessionsManagementService,
            new (class extends mock<ISessionsManagementService>() {
                override readonly onDidChangeSession = changed.event;
                override getSession(resource: URI): ISession | undefined {
                    return known && isEqual(resource, session.resource) ? session : undefined;
                }
                override getSessionForChatResource() {
                    return undefined;
                }
            })()
        );
        const element = $('.test-chat');
        element.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px;';
        document.body.appendChild(element);
        store.add(toDisposable(() => element.remove()));
        const opened: string[] = [];
        let holds = 0;
        store.add(
            services.createInstance(SessionChatDropTarget, element, {
                chat: () => undefined,
                open: (chats) => opened.push(...chats.map((chat) => chat.toString())),
                holdSessions: () => {
                    holds++;
                    return toDisposable(() => holds--);
                }
            })
        );
        // A drag of another window has the session only in its data
        const drag = new DragEvent('dragstart', { dataTransfer: new DataTransfer() });
        fillSessionDataTransfer(drag, session);
        const init: DragEventInit = {
            bubbles: true,
            cancelable: true,
            dataTransfer: drag.dataTransfer,
            clientX: 200,
            clientY: 150
        };
        element.dispatchEvent(new DragEvent('dragenter', init));
        const overlay = element.querySelector<HTMLElement>('.session-chat-drop-overlay');
        const dragged = { overlay: !!overlay, holds };
        overlay?.dispatchEvent(new DragEvent('drop', init));
        const dropped = { opened: [...opened], holds };
        known = true;
        changed.fire([{ session, kind: 'added' }]);
        await timeout(0);

        assert.deepStrictEqual(
            { dragged, dropped, loaded: { opened, holds } },
            {
                dragged: { overlay: true, holds: 1 },
                dropped: { opened: [], holds: 1 },
                loaded: { opened: ['test-chat:/dragged'], holds: 0 }
            }
        );
    });
});
