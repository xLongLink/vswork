/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/searchEditorEmptyState.css';
import { $, append, isHTMLElement } from '@vswork/core/browser/dom.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { autorun, constObservable } from '@vswork/core/common/observable.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import {
    EditorContributionInstantiation,
    registerEditorContribution
} from '@vswork/editor/browser/editorExtensions.js';
import { observableCodeEditor } from '@vswork/editor/browser/observableCodeEditor.js';
import { IEditorContribution } from '@vswork/editor/common/editorCommon.js';
import { Action2, MenuRegistry, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { SessionsEmptyStateActions } from '@vswork/workbench/browser/parts/sessions/sessionsEmptyStateActions.js';
import { SessionsEmptyStateLayout } from '@vswork/workbench/browser/parts/sessions/sessionsEmptyStateLayout.js';
import { searchViewIcon } from '@vswork/workbench/contrib/search/browser/searchIcons.js';
import { InSearchEditor, SearchEditorScheme } from '@vswork/workbench/contrib/searchEditor/browser/constants.js';
import { SearchEditor } from '@vswork/workbench/contrib/searchEditor/browser/searchEditor.js';
import { EmptyFileEditorInput } from '@vswork/workbench/contrib/sessions/browser/emptyFileEditorInput.js';
import { NEW_FILE_TAB_COMMAND_ID } from '@vswork/workbench/contrib/sessions/common/sessionCommands.js';
import { IEditorService } from '@vswork/workbench/services/editor/common/editorService.js';

import { AgentsWindowMenus } from '../../../browser/agentsWindowMenus.js';

export const RUN_EMPTY_SEARCH_COMMAND_ID = 'sessions.searchEditor.runSearch';

export class SearchEditorEmptyStateContribution extends Disposable implements IEditorContribution {
    static readonly ID = 'sessions.searchEditor.emptyState';

    constructor(editor: ICodeEditor, @IInstantiationService instantiationService: IInstantiationService) {
        super();

        const editorObservable = observableCodeEditor(editor);
        this._register(
            autorun((reader) => {
                const model = editorObservable.model.read(reader);
                if (model?.uri.scheme !== SearchEditorScheme) {
                    return;
                }
                editorObservable.versionId.read(reader);
                if (model.getValueLength() !== 0) {
                    return;
                }

                const container = $('.sessions-search-empty-state');
                const content = append(container, $('.sessions-empty-state-content'));
                reader.store.add(
                    instantiationService.createInstance(
                        SessionsEmptyStateActions,
                        content,
                        AgentsWindowMenus.EmptySearchEditorActions,
                        {
                            ariaLabel: localize('searchEditor.emptyActions', 'Search actions'),
                            telemetrySource: 'searchEditor.emptyState',
                            menuOptions: { arg: editor }
                        }
                    )
                );
                reader.store.add(
                    editorObservable.createOverlayWidget({
                        domNode: container,
                        position: constObservable(null),
                        minContentWidthInPx: constObservable(0),
                        allowEditorOverflow: false
                    })
                );
                const results = editor.getContainerDomNode();
                const pane = results.parentElement;
                const query = results.previousElementSibling;
                const layout =
                    pane?.classList.contains('search-editor') && isHTMLElement(query)
                        ? reader.store.add(new SessionsEmptyStateLayout(pane, [query, results], content))
                        : undefined;
                reader.store.add(
                    autorun((reader) => {
                        const { width, height } = editorObservable.layoutInfo.read(reader);
                        container.style.width = `${width}px`;
                        container.style.height = `${height}px`;
                        layout?.layout();
                    })
                );
            })
        );
    }
}

registerEditorContribution(
    SearchEditorEmptyStateContribution.ID,
    SearchEditorEmptyStateContribution,
    EditorContributionInstantiation.AfterFirstRender
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: RUN_EMPTY_SEARCH_COMMAND_ID,
                title: localize2('searchEditor.runSearch', 'Run Search'),
                icon: searchViewIcon,
                keybinding: {
                    primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyR,
                    when: InSearchEditor,
                    weight: KeybindingWeight.SessionsContrib
                },
                menu: { id: AgentsWindowMenus.EmptySearchEditorActions, group: 'navigation', order: 1 }
            });
        }

        async run(accessor: ServicesAccessor, control?: ICodeEditor): Promise<void> {
            const editorService = accessor.get(IEditorService);
            const pane = control
                ? editorService.visibleEditorPanes.find(
                      (pane) => pane instanceof SearchEditor && pane.getControl() === control
                  )
                : editorService.activeEditorPane;
            if (pane instanceof SearchEditor) {
                await pane.triggerSearch({ resetCursor: false });
            }
        }
    }
);

MenuRegistry.appendMenuItem(AgentsWindowMenus.EmptySearchEditorActions, {
    command: {
        id: NEW_FILE_TAB_COMMAND_ID,
        title: localize2('searchEditor.openFiles', 'Open Files'),
        icon: EmptyFileEditorInput.ICON
    },
    group: 'navigation',
    order: 2
});
