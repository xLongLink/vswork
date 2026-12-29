/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IActiveCodeEditor, ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { IBulkEditService } from '@vswork/editor/browser/services/bulkEditService.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { EditorType } from '@vswork/editor/common/editorCommon.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { CopyAction } from '@vswork/editor/contrib/clipboard/browser/clipboard.js';
import { createTextModel } from '@vswork/editor/tests/common/testTextModel.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { ITextDiffEditorPane, IVisibleEditorPane } from '../../../../../src/common/editor.js';
import { registerChatCodeBlockActions } from '../../../../../src/contrib/chat/browser/actions/chatCodeblockActions.js';
import { InsertCodeBlockOperation } from '../../../../../src/contrib/chat/browser/actions/codeBlockOperations.js';
import {
    IChatCodeBlockContextProviderService,
    IChatCodeBlockInfo,
    IChatWidget,
    IChatWidgetService
} from '../../../../../src/contrib/chat/browser/chat.js';
import { ICodeBlockActionContext } from '../../../../../src/contrib/chat/browser/widget/chatContentParts/codeBlockPart.js';
import { IChatService, IChatUserActionEvent } from '../../../../../src/contrib/chat/common/chatService/chatService.js';
import { IChatSessionsService } from '../../../../../src/contrib/chat/common/chatSessionsService.js';
import { IChatResponseModel } from '../../../../../src/contrib/chat/common/model/chatModel.js';
import { LocalChatSessionUri } from '../../../../../src/contrib/chat/common/model/chatUri.js';
import { IChatResponseViewModel, IChatViewModel } from '../../../../../src/contrib/chat/common/model/chatViewModel.js';
import {
    IAiEditTelemetryService,
    IEditTelemetryCodeAcceptedData
} from '../../../../../src/contrib/editTelemetry/browser/telemetry/aiEditTelemetry/aiEditTelemetryService.js';
import { IActiveNotebookEditor, INotebookEditor } from '../../../../../src/contrib/notebook/browser/notebookBrowser.js';
import { CellKind, NOTEBOOK_EDITOR_ID } from '../../../../../src/contrib/notebook/common/notebookCommon.js';
import { IEditorService } from '../../../../../src/services/editor/common/editorService.js';
import { ITextFileService } from '../../../../../src/services/textfile/common/textfiles.js';
import { withTestNotebook } from '../../../notebook/browser/testNotebookEditor.js';
import { MockChatSessionsService } from '../../common/mockChatSessionsService.js';

suite('Chat code-block action telemetry', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    let instantiationService: TestInstantiationService;
    let accepted: IEditTelemetryCodeAcceptedData[];
    let userActions: IChatUserActionEvent[];
    let clipboardWrites: string[];
    let selection: Selection;
    let context: ICodeBlockActionContext;
    let editor: IActiveCodeEditor;

    let codeBlockActions: IDisposable;
    suiteSetup(() => (codeBlockActions = registerChatCodeBlockActions()));
    suiteTeardown(() => codeBlockActions.dispose());

    setup(() => {
        instantiationService = store.add(new TestInstantiationService());
        const chatSessionsService = new MockChatSessionsService();
        chatSessionsService.setContributions(
            [
                ['agent-host-copilotcli', 'copilotcli'],
                ['agent-host-claude', 'claude'],
                ['agent-host-codex', 'codex'],
                ['remote-test-copilotcli', 'copilotcli'],
                ['remote-private-machine-codex-openai', 'codex-openai'],
                ['custom-agent-session', 'custom-provider']
            ].map(([type, agentHostProviderId]) => ({
                type,
                agentHostProviderId,
                name: type,
                displayName: type,
                description: ''
            }))
        );
        instantiationService.stub(IChatSessionsService, chatSessionsService);
        accepted = [];
        userActions = [];
        clipboardWrites = [];
        selection = new Selection(1, 1, 1, 1);
        context = createContext(URI.parse('agent-host-copilotcli:/session#chat'));
        const model = store.add(createTextModel('const value = 1;'));
        editor = new (class extends mock<IActiveCodeEditor>() {
            override getEditorType() {
                return EditorType.ICodeEditor;
            }
            override hasModel(): this is IActiveCodeEditor {
                return true;
            }
            override getModel() {
                return model;
            }
            override getSelection() {
                return selection;
            }
            override getSelections() {
                return [selection];
            }
            override focus() {}
        })();

        instantiationService.stub(IAiEditTelemetryService, { handleCodeAccepted: (data) => accepted.push(data) });
        instantiationService.stub(IChatService, { notifyUserAction: (event) => userActions.push(event) });
        instantiationService.stub(IClipboardService, {
            writeText: (text) =>
                asPromise(() => {
                    clipboardWrites.push(text);
                })
        });
        instantiationService.stub(ICodeEditorService, {
            getFocusedCodeEditor: () => editor,
            listCodeEditors: () => [editor]
        });
        instantiationService.stub(IChatWidgetService, { lastFocusedWidget: undefined });
        instantiationService.stub(IChatCodeBlockContextProviderService, {
            providers: [{ getCodeBlockContext: () => context }]
        });
        instantiationService.stub(IEditorService, {
            activeTextEditorControl: editor,
            visibleTextEditorControls: [],
            openEditor: () => asPromise(() => upcastPartial<ITextDiffEditorPane>({}))
        });
        instantiationService.stub(ITextFileService, {
            files: upcastPartial<ITextFileService['files']>({ get: () => undefined }),
            untitled: upcastPartial<ITextFileService['untitled']>({ get: () => undefined })
        });
        instantiationService.stub(IBulkEditService, {
            apply: () => Promise.resolve({ isApplied: true, ariaSummary: '' })
        });
        instantiationService.stub(ILanguageService, {});
        instantiationService.stub(IDialogService, { info: async () => {} });
        instantiationService.stub(ILogService, new NullLogService());
        instantiationService.stub(IContextKeyService, {});
    });

    function createContext(sessionResource: URI): ICodeBlockActionContext {
        return {
            code: 'const value = 1;',
            codeBlockIndex: 0,
            languageId: 'typescript',
            chatSessionResource: sessionResource,
            element: upcastPartial<IChatResponseViewModel>({
                sessionResource,
                requestId: 'request-origin',
                setVote: () => {},
                session: upcastPartial<IChatViewModel>({ getItems: () => [] }),
                model: upcastPartial<IChatResponseModel>({})
            })
        };
    }

    async function runCommand(id: string): Promise<void> {
        const command = CommandsRegistry.getCommand(id);
        assert.ok(command);
        await command.handler(instantiationService, context);
    }

    for (const [name, resource, sessionId, isAgentHostSession, provider] of [
        ['local', LocalChatSessionUri.forSession('local-session'), 'local-session', false, undefined],
        [
            'Copilot',
            URI.parse('agent-host-copilotcli:/session#chat'),
            'agent-host-copilotcli:/session#chat',
            true,
            'copilotcli'
        ],
        ['Claude', URI.parse('agent-host-claude:/session#chat'), 'agent-host-claude:/session#chat', true, 'claude'],
        ['Codex', URI.parse('agent-host-codex:/session#chat'), 'agent-host-codex:/session#chat', true, 'codex'],
        ['remote', URI.parse('remote-test-copilotcli:/session#chat'), 'session#chat', true, 'copilotcli'],
        [
            'hyphenated remote provider',
            URI.parse('remote-private-machine-codex-openai:/session#chat'),
            'session#chat',
            true,
            'codex-openai'
        ],
        [
            'custom contribution',
            URI.parse('custom-agent-session:/session#chat'),
            'custom-agent-session:/session#chat',
            false,
            'custom-provider'
        ],
        [
            'missing contribution',
            URI.parse('agent-host-unregistered:/session#chat'),
            'agent-host-unregistered:/session#chat',
            true,
            'unknown'
        ]
    ] as const) {
        test(`correlates all four code-block actions for ${name}`, async () => {
            context = createContext(resource);
            await runCommand('workbench.action.chat.copyCodeBlock');
            assert.ok(CopyAction);
            await CopyAction.runCommand(instantiationService, undefined);
            await runCommand('workbench.action.chat.insertIntoNewFile');
            await instantiationService.createInstance(InsertCodeBlockOperation).run(context);

            assert.deepStrictEqual(
                accepted.map((data) => ({
                    method: data.acceptanceMethod,
                    requestId: data.sourceRequestId,
                    sessionId: data.chatSessionId,
                    agentSessionId: data.agentSessionId,
                    isAgentHostSession: data.isAgentHostSession,
                    provider: data.provider,
                    feature: data.feature,
                    presentation: data.presentation
                })),
                ['copyButton', 'copyManual', 'insertInNewFile', 'insertAtCursor'].map((method) => ({
                    method,
                    requestId: 'request-origin',
                    sessionId,
                    agentSessionId: undefined,
                    isAgentHostSession,
                    provider,
                    feature: 'sideBarChat',
                    presentation: 'codeBlock'
                }))
            );
        });
    }

    test('preserves native selected-copy handling and correlates the action', async () => {
        assert.ok(CopyAction);
        selection = new Selection(1, 1, 1, 6);
        let nativeCopyCalled = false;
        store.add(
            CopyAction.addImplementation(49000, 'test-native-copy', () => {
                nativeCopyCalled = true;
                return true;
            })
        );
        await CopyAction.runCommand(instantiationService, undefined);

        assert.deepStrictEqual(
            {
                nativeCopyCalled,
                clipboardWrites,
                copiedCharacters: accepted[0]?.editDeltaInfo?.charsAdded,
                requestId: accepted[0]?.sourceRequestId,
                sessionId: accepted[0]?.chatSessionId
            },
            {
                nativeCopyCalled: true,
                clipboardWrites: [],
                copiedCharacters: 5,
                requestId: 'request-origin',
                sessionId: 'agent-host-copilotcli:/session#chat'
            }
        );
    });

    for (const method of ['toolbar', 'whole-block keyboard'] as const) {
        test(`does not report ${method} copy before the clipboard write completes`, async () => {
            const write = new DeferredPromise<void>();
            instantiationService.stub(IClipboardService, { writeText: () => write.p });
            assert.ok(CopyAction);
            const copying =
                method === 'toolbar'
                    ? runCommand('workbench.action.chat.copyCodeBlock')
                    : CopyAction.runCommand(instantiationService, undefined);
            assert.deepStrictEqual({ accepted, userActions }, { accepted: [], userActions: [] });
            await write.complete();
            await copying;
            assert.strictEqual(accepted.length, 1);
        });

        test(`does not report a failed ${method} clipboard write`, async () => {
            instantiationService.stub(IClipboardService, {
                writeText: () => {
                    return Promise.reject(new Error('clipboard failure'));
                }
            });
            await assert.rejects(async () => {
                if (method === 'toolbar') {
                    await runCommand('workbench.action.chat.copyCodeBlock');
                } else {
                    assert.ok(CopyAction);
                    await CopyAction.runCommand(instantiationService, undefined);
                }
            }, /clipboard failure/);
            assert.deepStrictEqual({ accepted, userActions }, { accepted: [], userActions: [] });
        });
    }

    test('does not report insertion without an editor', async () => {
        instantiationService.stub(IEditorService, {
            activeTextEditorControl: undefined,
            visibleTextEditorControls: []
        });
        let notified = false;
        instantiationService.stub(IDialogService, {
            info: () =>
                asPromise(() => {
                    notified = true;
                })
        });
        await instantiationService.createInstance(InsertCodeBlockOperation).run(context);
        assert.deepStrictEqual({ accepted, userActions, notified }, { accepted: [], userActions: [], notified: true });
    });

    test('does not report insertion into a read-only text file', async () => {
        instantiationService.stub(ITextFileService, {
            files: upcastPartial<ITextFileService['files']>({
                get: () =>
                    upcastPartial<NonNullable<ReturnType<ITextFileService['files']['get']>>>({ isReadonly: () => true })
            })
        });
        let notified = false;
        instantiationService.stub(IDialogService, {
            info: () =>
                asPromise(() => {
                    notified = true;
                })
        });
        await instantiationService.createInstance(InsertCodeBlockOperation).run(context);
        assert.deepStrictEqual({ accepted, userActions, notified }, { accepted: [], userActions: [], notified: true });
    });

    test('does not report an unapplied bulk edit', async () => {
        instantiationService.stub(IBulkEditService, {
            apply: () => Promise.resolve({ isApplied: false, ariaSummary: '' })
        });
        await instantiationService.createInstance(InsertCodeBlockOperation).run(context);
        assert.deepStrictEqual({ accepted, userActions }, { accepted: [], userActions: [] });
    });

    for (const isReadOnly of [false, true]) {
        test(`reports notebook insertion only when the cell is created (read-only model: ${isReadOnly})`, async () => {
            await withTestNotebook(
                [['before', 'typescript', CellKind.Code]],
                async (notebookEditor, viewModel, _disposables, accessor) => {
                    viewModel.updateOptions({ isReadOnly });
                    instantiationService.stub(IEditorService, {
                        activeEditorPane: upcastPartial<IVisibleEditorPane>({
                            getId: () => NOTEBOOK_EDITOR_ID,
                            getControl: () => notebookEditor
                        }),
                        visibleTextEditorControls: []
                    });
                    instantiationService.stub(ILanguageService, accessor.get(ILanguageService));
                    await instantiationService.createInstance(InsertCodeBlockOperation).run(context);
                    assert.deepStrictEqual(
                        {
                            cells: viewModel.viewCells.map((cell) => cell.getText()),
                            methods: accepted.map((data) => data.acceptanceMethod),
                            userActionCount: userActions.length
                        },
                        isReadOnly
                            ? { cells: ['before'], methods: [], userActionCount: 0 }
                            : { cells: ['before', context.code], methods: ['insertAtCursor'], userActionCount: 1 }
                    );
                }
            );
        });
    }

    test('does not report insertion into a read-only notebook', async () => {
        instantiationService.stub(IEditorService, {
            activeEditorPane: upcastPartial<IVisibleEditorPane>({
                getId: () => NOTEBOOK_EDITOR_ID,
                getControl: () =>
                    upcastPartial<INotebookEditor>({
                        hasModel(): this is IActiveNotebookEditor {
                            return true;
                        },
                        isReadOnly: true
                    })
            }),
            visibleTextEditorControls: []
        });
        let notified = false;
        instantiationService.stub(IDialogService, {
            info: () =>
                asPromise(() => {
                    notified = true;
                })
        });
        await instantiationService.createInstance(InsertCodeBlockOperation).run(context);
        assert.deepStrictEqual({ accepted, userActions, notified }, { accepted: [], userActions: [], notified: true });
    });

    test('propagates failed bulk edits without reporting acceptance', async () => {
        instantiationService.stub(IBulkEditService, {
            apply: () => {
                return Promise.reject(new Error('edit failure'));
            }
        });
        await assert.rejects(
            () => instantiationService.createInstance(InsertCodeBlockOperation).run(context),
            /edit failure/
        );
        assert.deepStrictEqual({ accepted, userActions }, { accepted: [], userActions: [] });
    });

    test('does not report a cancelled new-file editor', async () => {
        instantiationService.stub(IEditorService, { openEditor: () => Promise.resolve(undefined) });
        await runCommand('workbench.action.chat.insertIntoNewFile');
        assert.deepStrictEqual({ accepted, userActions }, { accepted: [], userActions: [] });
    });

    test('propagates new-file failures without reporting acceptance', async () => {
        instantiationService.stub(IEditorService, {
            openEditor: () => {
                return Promise.reject(new Error('open failure'));
            }
        });
        await assert.rejects(() => runCommand('workbench.action.chat.insertIntoNewFile'), /open failure/);
        assert.deepStrictEqual({ accepted, userActions }, { accepted: [], userActions: [] });
    });
});

suite('Chat code-block navigation', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    let actions: IDisposable;
    suiteSetup(() => (actions = registerChatCodeBlockActions()));
    suiteTeardown(() => actions.dispose());

    for (const reverse of [false, true]) {
        test(`continues ${reverse ? 'backward' : 'forward'} from preview controls through mixed blocks`, async () => {
            const instantiation = store.add(new TestInstantiationService());
            const container = mainWindow.document.createElement('div');
            mainWindow.document.body.appendChild(container);
            store.add(toDisposable(() => container.remove()));
            const controls = [0, 1, 2].map(() => container.appendChild(mainWindow.document.createElement('button')));
            const model = store.add(createTextModel('const value = 1;'));
            const editor = upcastPartial<ICodeEditor>({ getModel: () => model });
            let focusedEditor: ICodeEditor | undefined;
            const response = upcastPartial<IChatResponseViewModel>({ id: 'preview-response', setVote: () => {} });
            const otherResponse = upcastPartial<IChatResponseViewModel>({ id: 'other-response', setVote: () => {} });
            const visited: number[] = [];
            const revealed: string[] = [];
            const blocks: IChatCodeBlockInfo[] = controls.map((control, index) => ({
                ownerMarkdownPartId: 'mixed-blocks',
                codeBlockIndex: index,
                elementId: response.id,
                chatSessionResource: URI.parse('chat-session:/navigation'),
                codemapperUri: undefined,
                uri: index === 1 ? model.uri : undefined,
                get isFocused() {
                    return index !== 1 && mainWindow.document.activeElement === control;
                },
                focus: () => {
                    control.focus();
                    focusedEditor = index === 1 ? editor : undefined;
                    visited.push(index);
                }
            }));
            instantiation.stub(ICodeEditorService, { getFocusedCodeEditor: () => focusedEditor ?? null });
            instantiation.stub(IChatWidgetService, {
                lastFocusedWidget: upcastPartial<IChatWidget>({
                    inputEditor: upcastPartial<ICodeEditor>({ hasWidgetFocus: () => false }),
                    viewModel: upcastPartial<IChatViewModel>({ getItems: () => [response, otherResponse] }),
                    getFocus: () => otherResponse,
                    getElementFromNode: (node) => (container.contains(node) ? response : undefined),
                    getCodeBlockInfoForEditor: (uri) => (isEqual(uri, model.uri) ? blocks[1] : undefined),
                    getCodeBlockInfosForResponse: (item) => (item === response ? blocks : []),
                    reveal: (item) => revealed.push(item.id)
                })
            });
            controls[reverse ? 2 : 0].focus();
            const command = CommandsRegistry.getCommand(
                `workbench.action.chat.${reverse ? 'previous' : 'next'}CodeBlock`
            );
            assert.ok(command);
            for (let step = 0; step < 3; step++) {
                await command.handler(instantiation);
            }
            assert.deepStrictEqual(
                { visited, revealed },
                { visited: reverse ? [1, 0, 2] : [1, 2, 0], revealed: [response.id, response.id, response.id] }
            );
        });
    }
});
