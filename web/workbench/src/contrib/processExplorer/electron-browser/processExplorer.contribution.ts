/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '../../../browser/editor.js';
import { EditorExtensions } from '../../../common/editor.js';
import { ProcessExplorerEditorInput } from '../browser/processExplorerEditorInput.js';
import { NativeProcessExplorerEditor } from './processExplorerEditor.js';

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(
        NativeProcessExplorerEditor,
        NativeProcessExplorerEditor.ID,
        localize('processExplorer', 'Process Explorer')
    ),
    [new SyncDescriptor(ProcessExplorerEditorInput)]
);
