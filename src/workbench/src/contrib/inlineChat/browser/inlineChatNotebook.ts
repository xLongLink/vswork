/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';

import { INotebookEditorService } from '../../notebook/browser/services/notebookEditorService.js';
import { CellUri } from '../../notebook/common/notebookCommon.js';
import { InlineChatController } from './inlineChatController.js';
import { IInlineChatSessionService } from './inlineChatSessionService.js';

export class InlineChatNotebookContribution {
    readonly #store = new DisposableStore();

    constructor(
        @IInlineChatSessionService sessionService: IInlineChatSessionService,
        @INotebookEditorService notebookEditorService: INotebookEditorService
    ) {
        this.#store.add(
            sessionService.onWillStartSession((newSessionEditor) => {
                const candidate = CellUri.parse(newSessionEditor.getModel().uri);
                if (!candidate) {
                    return;
                }
                for (const notebookEditor of notebookEditorService.listNotebookEditors()) {
                    if (isEqual(notebookEditor.textModel?.uri, candidate.notebook)) {
                        let found = false;
                        const editors: ICodeEditor[] = [];
                        for (const [, codeEditor] of notebookEditor.codeEditors) {
                            editors.push(codeEditor);
                            found = codeEditor === newSessionEditor || found;
                        }
                        if (found) {
                            // found the this editor in the outer notebook editor -> make sure to
                            // cancel all sibling sessions
                            for (const editor of editors) {
                                if (editor !== newSessionEditor) {
                                    InlineChatController.get(editor)?.acceptSession()?.catch(onUnexpectedError);
                                }
                            }
                            break;
                        }
                    }
                }
            })
        );
    }

    dispose(): void {
        this.#store.dispose();
    }
}
