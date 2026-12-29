/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { Schemas } from '@vswork/core/common/network.js';
import { join } from '@vswork/core/common/path.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { IEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { areSameExtensions } from '@vswork/platform/extensionManagement/common/extensionManagementUtil.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';

import { EditorInputCapabilities, IUntypedEditorInput } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { ExtensionEditorTab, IExtension } from './extensions.js';

const ExtensionEditorIcon = registerIcon(
    'extensions-editor-label-icon',
    Codicon.extensions,
    localize('extensionsEditorLabelIcon', 'Icon of the extensions editor label.')
);

export interface IExtensionEditorOptions extends IEditorOptions {
    showPreReleaseVersion?: boolean;
    tab?: ExtensionEditorTab;
    feature?: string;
    sideByside?: boolean;
}

export class ExtensionsInput extends EditorInput {
    static readonly ID = 'workbench.extensions.input2';

    override get typeId(): string {
        return ExtensionsInput.ID;
    }

    override get capabilities(): EditorInputCapabilities {
        return EditorInputCapabilities.Readonly | EditorInputCapabilities.Singleton;
    }

    override get resource() {
        return URI.from({ scheme: Schemas.extension, path: join(this._extension.identifier.id, 'extension') });
    }

    constructor(private _extension: IExtension) {
        super();
    }

    get extension(): IExtension {
        return this._extension;
    }

    override getName(): string {
        return localize('extensionsInputName', 'Extension: {0}', this._extension.displayName);
    }

    override getIcon(): ThemeIcon | undefined {
        return ExtensionEditorIcon;
    }

    override matches(other: EditorInput | IUntypedEditorInput): boolean {
        if (super.matches(other)) {
            return true;
        }

        return (
            other instanceof ExtensionsInput &&
            areSameExtensions(this._extension.identifier, other._extension.identifier)
        );
    }
}
