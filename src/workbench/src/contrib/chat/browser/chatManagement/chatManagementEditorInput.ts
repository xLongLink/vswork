/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import * as nls from '@vswork/core/nls.js';
import { IModalEditorOptions, IModalEditorOptionsProvider } from '@vswork/platform/editor/common/editor.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';

import { EditorInputCapabilities, IUntypedEditorInput } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';

const ModelsManagementEditorIcon = registerIcon(
    'models-management-editor-label-icon',
    Codicon.settings,
    nls.localize('modelsManagementEditorLabelIcon', 'Icon of the Models Management editor label.')
);

export class ModelsManagementEditorInput extends EditorInput implements IModalEditorOptionsProvider {
    static readonly ID: string = 'workbench.input.modelsManagement';

    readonly resource = undefined;

    override get capabilities(): EditorInputCapabilities {
        return super.capabilities | EditorInputCapabilities.Singleton | EditorInputCapabilities.RequiresModal;
    }

    constructor() {
        super();
    }

    override matches(otherInput: EditorInput | IUntypedEditorInput): boolean {
        return super.matches(otherInput) || otherInput instanceof ModelsManagementEditorInput;
    }

    override get typeId(): string {
        return ModelsManagementEditorInput.ID;
    }

    override getName(): string {
        return nls.localize('modelsManagementEditorInputName', 'Language Models');
    }

    override getIcon(): ThemeIcon {
        return ModelsManagementEditorIcon;
    }

    /** In a modal, the header lists this editor and what opens beside it, such as Model Routers or the models file, as tabs. */
    getModalEditorOptions(): IModalEditorOptions {
        return { showEditorsInHeader: true };
    }

    override resolve(): Promise<null> {
        return Promise.resolve(null);
    }
}
