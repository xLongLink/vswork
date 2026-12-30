/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { KeyCode } from '@vswork/core/common/keyCodes.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { BrowserViewCommandId } from '@vswork/platform/browserView/common/browserView.js';
import {
    ContextKeyExpr,
    IContextKey,
    IContextKeyService,
    RawContextKey
} from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IBrowserViewModel } from '../../common/browserView.js';
import {
    BROWSER_EDITOR_ACTIVE,
    BrowserActionCategory,
    BrowserActionGroup,
    BrowserEditor,
    BrowserEditorContribution,
    CONTEXT_BROWSER_HAS_ERROR,
    CONTEXT_BROWSER_HAS_URL
} from '../browserEditor.js';

const CONTEXT_BROWSER_DEVTOOLS_OPEN = new RawContextKey<boolean>(
    'browserDevToolsOpen',
    false,
    localize('browser.devToolsOpen', 'Whether developer tools are open for the current browser view')
);

class BrowserEditorDevToolsContribution extends BrowserEditorContribution {
    private readonly _devToolsOpenContext: IContextKey<boolean>;

    constructor(editor: BrowserEditor, @IContextKeyService contextKeyService: IContextKeyService) {
        super(editor);
        this._devToolsOpenContext = CONTEXT_BROWSER_DEVTOOLS_OPEN.bindTo(contextKeyService);
    }

    protected override onModelAttached(model: IBrowserViewModel, store: DisposableStore): void {
        this._devToolsOpenContext.set(model.isDevToolsOpen);
        store.add(
            model.onDidChangeDevToolsState((e) => {
                this._devToolsOpenContext.set(e.isDevToolsOpen);
            })
        );
    }

    override onModelDetached(): void {
        this._devToolsOpenContext.reset();
    }
}

BrowserEditor.registerContribution(BrowserEditorDevToolsContribution);

class ToggleDevToolsAction extends Action2 {
    static readonly ID = BrowserViewCommandId.ToggleDevTools;

    constructor() {
        super({
            id: ToggleDevToolsAction.ID,
            title: localize2('browser.toggleDevToolsAction', 'Developer Tools'),
            category: BrowserActionCategory,
            icon: Codicon.developerTools,
            f1: true,
            precondition: ContextKeyExpr.and(
                BROWSER_EDITOR_ACTIVE,
                CONTEXT_BROWSER_HAS_URL,
                CONTEXT_BROWSER_HAS_ERROR.negate()
            ),
            toggled: ContextKeyExpr.equals(CONTEXT_BROWSER_DEVTOOLS_OPEN.key, true),
            menu: { id: MenuId.BrowserActionsToolbar, group: BrowserActionGroup.Tools, order: 2 },
            keybinding: { weight: KeybindingWeight.WorkbenchContrib, primary: KeyCode.F12 }
        });
    }

    async run(
        accessor: ServicesAccessor,
        browserEditor = accessor.get(IEditorService).activeEditorPane
    ): Promise<void> {
        if (browserEditor instanceof BrowserEditor) {
            await browserEditor.model?.toggleDevTools();
        }
    }
}

registerAction2(ToggleDevToolsAction);
