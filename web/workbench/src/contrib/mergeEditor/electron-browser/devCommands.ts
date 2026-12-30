/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { randomPath } from '@vswork/core/common/extpath.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ILocalizedString } from '@vswork/platform/action/common/action.js';
import { Action2, IAction2Options } from '@vswork/platform/actions/common/actions.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';

import { IResourceMergeEditorInput } from '../../../common/editor.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { MergeEditor } from '../browser/view/mergeEditor.js';
import { MergeEditorViewModel } from '../browser/view/viewModel.js';
import { MergeEditorContents } from '../common/mergeEditor.js';

const MERGE_EDITOR_CATEGORY: ILocalizedString = localize2('mergeEditor', 'Merge Editor (Dev)');

export class MergeEditorOpenContentsFromJSON extends Action2 {
    constructor() {
        super({
            id: 'merge.dev.openContentsJson',
            category: MERGE_EDITOR_CATEGORY,
            title: localize2('merge.dev.openState', 'Open Merge Editor State from JSON'),
            icon: Codicon.layoutCentered,
            f1: true
        });
    }

    async run(
        accessor: ServicesAccessor,
        args?: { data?: MergeEditorContents; resultState?: 'initial' | 'current' }
    ): Promise<void> {
        const quickInputService = accessor.get(IQuickInputService);
        const clipboardService = accessor.get(IClipboardService);
        const editorService = accessor.get(IEditorService);
        const languageService = accessor.get(ILanguageService);
        const env = accessor.get(INativeEnvironmentService);
        const fileService = accessor.get(IFileService);

        if (!args) {
            args = {};
        }

        let content: MergeEditorContents;
        if (!args.data) {
            const result = await quickInputService.input({
                prompt: localize('mergeEditor.enterJSON', 'Enter JSON'),
                value: await clipboardService.readText()
            });
            if (result === undefined) {
                return;
            }
            content =
                result !== ''
                    ? (JSON.parse(result) as MergeEditorContents)
                    : { base: '', input1: '', input2: '', result: '', languageId: 'plaintext' };
        } else {
            content = args.data;
        }

        const targetDir = URI.joinPath(env.tmpDir, randomPath());

        const extension = languageService.getExtensions(content.languageId)[0] || '';

        const baseUri = URI.joinPath(targetDir, `/base${extension}`);
        const input1Uri = URI.joinPath(targetDir, `/input1${extension}`);
        const input2Uri = URI.joinPath(targetDir, `/input2${extension}`);
        const resultUri = URI.joinPath(targetDir, `/result${extension}`);
        const initialResultUri = URI.joinPath(targetDir, `/initialResult${extension}`);

        async function writeFile(uri: URI, content: string): Promise<void> {
            await fileService.writeFile(uri, VSBuffer.fromString(content));
        }

        const shouldOpenInitial = await promptOpenInitial(quickInputService, args.resultState);

        await Promise.all([
            writeFile(baseUri, content.base),
            writeFile(input1Uri, content.input1),
            writeFile(input2Uri, content.input2),
            writeFile(resultUri, shouldOpenInitial ? content.initialResult || '' : content.result),
            writeFile(initialResultUri, content.initialResult || '')
        ]);

        const input: IResourceMergeEditorInput = {
            base: { resource: baseUri },
            input1: { resource: input1Uri, label: 'Input 1', description: 'Input 1', detail: '(from JSON)' },
            input2: { resource: input2Uri, label: 'Input 2', description: 'Input 2', detail: '(from JSON)' },
            result: { resource: resultUri }
        };
        await editorService.openEditor(input);
    }
}

async function promptOpenInitial(quickInputService: IQuickInputService, resultStateOverride?: 'initial' | 'current') {
    if (resultStateOverride) {
        return resultStateOverride === 'initial';
    }
    const result = await quickInputService.pick(
        [
            { label: 'result', result: false },
            { label: 'initial result', result: true }
        ],
        { canPickMany: false }
    );
    return result?.result;
}

abstract class MergeEditorAction extends Action2 {
    constructor(desc: Readonly<IAction2Options>) {
        super(desc);
    }

    run(accessor: ServicesAccessor): void {
        const { activeEditorPane } = accessor.get(IEditorService);
        if (activeEditorPane instanceof MergeEditor) {
            const vm = activeEditorPane.viewModel.get();
            if (!vm) {
                return;
            }
            Promise.resolve(this.runWithViewModel(vm, accessor)).catch(onUnexpectedError);
        }
    }

    abstract runWithViewModel(viewModel: MergeEditorViewModel, accessor: ServicesAccessor): void | Promise<void>;
}

export class OpenSelectionInTemporaryMergeEditor extends MergeEditorAction {
    constructor() {
        super({
            id: 'merge.dev.openSelectionInTemporaryMergeEditor',
            category: MERGE_EDITOR_CATEGORY,
            title: localize2(
                'merge.dev.openSelectionInTemporaryMergeEditor',
                'Open Selection In Temporary Merge Editor'
            ),
            icon: Codicon.layoutCentered,
            f1: true
        });
    }

    override runWithViewModel(viewModel: MergeEditorViewModel, accessor: ServicesAccessor) {
        const rangesInBase = viewModel.selectionInBase.get()?.rangesInBase;
        if (!rangesInBase || rangesInBase.length === 0) {
            return Promise.resolve();
        }

        const base = rangesInBase.map((r) => viewModel.model.base.getValueInRange(r)).join('\n');

        const input1 = rangesInBase
            .map((r) =>
                viewModel.inputCodeEditorView1.editor
                    .getModel()!
                    .getValueInRange(viewModel.model.translateBaseRangeToInput(1, r))
            )
            .join('\n');

        const input2 = rangesInBase
            .map((r) =>
                viewModel.inputCodeEditorView2.editor
                    .getModel()!
                    .getValueInRange(viewModel.model.translateBaseRangeToInput(2, r))
            )
            .join('\n');

        const result = rangesInBase
            .map((r) =>
                viewModel.resultCodeEditorView.editor
                    .getModel()!
                    .getValueInRange(viewModel.model.translateBaseRangeToResult(r))
            )
            .join('\n');

        new MergeEditorOpenContentsFromJSON()
            .run(accessor, {
                data: {
                    base,
                    input1,
                    input2,
                    result,
                    languageId: viewModel.resultCodeEditorView.editor.getModel()!.getLanguageId()
                }
            })
            ?.catch(onUnexpectedError);
        return Promise.resolve();
    }
}
