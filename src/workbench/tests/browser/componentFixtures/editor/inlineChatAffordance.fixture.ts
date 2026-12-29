/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { URI } from '@vswork/core/common/uri.js';
import { observableCodeEditor } from '@vswork/editor/browser/observableCodeEditor.js';
import {
    CodeEditorWidget,
    ICodeEditorWidgetOptions
} from '@vswork/editor/browser/widget/codeEditor/codeEditorWidget.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { IMenuService, MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { MenuService } from '@vswork/platform/actions/common/menuService.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';

import { ChatContextKeys } from '../../../../src/contrib/chat/common/actions/chatContextKeys.js';
import { InlineChatAffordanceWidget } from '../../../../src/contrib/inlineChat/browser/inlineChatAffordanceWidget.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    createTextModel,
    defineComponentFixture,
    defineThemedFixtureGroup,
    registerWorkbenchServices
} from '../fixtureUtils.js';

// Register menu items
import '../../../../src/contrib/inlineChat/browser/inlineChatActions.js';
import '@vswork/editor/contrib/codeAction/browser/codeActionContributions.js';

import '../../../../src/contrib/inlineChat/browser/media/inlineChatEditorAffordance.css';
import '@vswork/core/browser/ui/codicons/codiconStyles.js';

const SAMPLE_CODE = `function greet(name: string): string {
	return "Hello, " + name;
}

greet("World");
`;

function renderInlineChatAffordance(
    { container, disposableStore, theme, focus }: ComponentFixtureContext,
    withSelection: boolean
): void {
    container.style.width = '500px';
    container.style.height = '180px';
    container.style.border = '1px solid var(--vscode-editorWidget-border)';

    // Register fake menu items scoped to this fixture's lifetime
    disposableStore.add(
        MenuRegistry.appendMenuItem(MenuId.InlineChatEditorAffordance, {
            group: '0_chat',
            order: 2,
            when: ChatContextKeys.enabled,
            command: {
                id: 'workbench.action.chat.attachSelection',
                title: 'Add Selection to Chat',
                icon: Codicon.attach
            }
        })
    );

    const instantiationService = createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: (reg) => {
            registerWorkbenchServices(reg);
            reg.define(IContextKeyService, ContextKeyService);
            reg.define(IMenuService, MenuService);
        }
    });

    const textModel = disposableStore.add(
        createTextModel(instantiationService, SAMPLE_CODE, URI.parse('inmemory://inline-chat.ts'), 'typescript')
    );

    const editor = disposableStore.add(
        instantiationService.createInstance(
            CodeEditorWidget,
            container,
            {
                automaticLayout: true,
                minimap: { enabled: false },
                lineNumbers: 'on',
                scrollBeyondLastLine: false,
                fontSize: 14,
                cursorBlinking: 'solid'
            },
            { contributions: [] } satisfies ICodeEditorWidgetOptions
        )
    );

    editor.setModel(textModel);

    // Set context keys required by InlineChatEditorAffordance menu items
    const contextKeyService = instantiationService.get(IContextKeyService);
    EditorContextKeys.readOnly.bindTo(contextKeyService).set(false);
    EditorContextKeys.hasNonEmptySelection.bindTo(contextKeyService).set(withSelection);
    EditorContextKeys.hasCodeActionsProvider.bindTo(contextKeyService).set(true);
    ChatContextKeys.enabled.bindTo(contextKeyService).set(true);

    const selection = withSelection ? new Selection(2, 9, 2, 28) : new Selection(2, 1, 2, 1);
    editor.setSelection(selection);
    focus(editor);

    disposableStore.add(
        instantiationService.createInstance(
            InlineChatAffordanceWidget,
            editor,
            observableCodeEditor(editor).cursorSelection.map((sel) => sel ?? undefined)
        )
    );
}

export default defineThemedFixtureGroup(
    { path: 'editor/' },
    {
        InlineChatAffordance: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) => renderInlineChatAffordance(context, true)
        })
    }
);
