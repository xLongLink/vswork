/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { getLeadingWhitespace } from '@vswork/core/common/strings.js';
import { URI } from '@vswork/core/common/uri.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { EditOperation } from '@vswork/editor/common/core/editOperation.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { ITextModel } from '@vswork/editor/common/model.js';

import { PromptHeaderAttributes } from '../../common/promptSyntax/promptFileParser.js';
import { IPromptsService } from '../../common/promptSyntax/service/promptsService.js';
import { formatArrayValue } from '../../common/promptSyntax/utils/promptEditHelper.js';
import {
    ILanguageModelToolsService,
    ToolAndToolSetEnablementMap
} from '../../common/tools/languageModelToolsService.js';

export class PromptFileRewriter {
    constructor(
        @ICodeEditorService private readonly _codeEditorService: ICodeEditorService,
        @IPromptsService private readonly _promptsService: IPromptsService,
        @ILanguageModelToolsService
        private readonly _languageModelToolsService: ILanguageModelToolsService
    ) {}

    public async openAndRewriteTools(
        uri: URI,
        newTools: ToolAndToolSetEnablementMap | undefined,
        _token: CancellationToken
    ): Promise<void> {
        const editor = await this._codeEditorService.openCodeEditor(
            { resource: uri },
            this._codeEditorService.getFocusedCodeEditor()
        );
        if (!editor || !editor.hasModel()) {
            return;
        }
        const model = editor.getModel();

        const promptAST = this._promptsService.getParsedPromptFile(model);
        if (!promptAST.header) {
            return undefined;
        }

        const toolsAttr = promptAST.header.getAttribute(PromptHeaderAttributes.tools);
        if (!toolsAttr) {
            return undefined;
        }

        editor.setSelection(toolsAttr.range);
        if (newTools === undefined) {
            this.rewriteAttribute(model, '', toolsAttr.range);
            return undefined;
        } else {
            this.rewriteTools(model, newTools, toolsAttr.value.range, toolsAttr.value.type === 'scalar');
        }
    }

    public rewriteTools(
        model: ITextModel,
        newTools: ToolAndToolSetEnablementMap,
        range: Range,
        isString: boolean
    ): void {
        const newToolNames = this._languageModelToolsService.toFullReferenceNames(newTools);
        this.rewriteToolNames(model, newToolNames, range, isString);
    }

    public rewriteToolNames(model: ITextModel, newToolNames: readonly string[], range: Range, isString: boolean): void {
        const entries = newToolNames.map((toolName) => formatArrayValue(toolName));
        const newEntries = entries.join(', ');
        const useScalar =
            isString && entries.length > 0 && entries.every((entry, index) => entry === newToolNames[index]);
        let newValue = useScalar ? newEntries : `[${newEntries}]`;
        if (range.startColumn === 1) {
            const line = model.getLineContent(range.startLineNumber);
            const indentation = getLeadingWhitespace(line);
            newValue = `${indentation || '  '}${newValue}`;
        }
        this.rewriteAttribute(model, newValue, range);
    }

    private rewriteAttribute(model: ITextModel, newValue: string, range: Range): void {
        model.pushStackElement();
        model.pushEditOperations(null, [EditOperation.replaceMove(range, newValue)], () => null);
        model.pushStackElement();
    }

    public async openAndRewriteName(uri: URI, newName: string, _token: CancellationToken): Promise<void> {
        const editor = await this._codeEditorService.openCodeEditor(
            { resource: uri },
            this._codeEditorService.getFocusedCodeEditor()
        );
        if (!editor || !editor.hasModel()) {
            return;
        }
        const model = editor.getModel();

        const promptAST = this._promptsService.getParsedPromptFile(model);
        if (!promptAST.header) {
            return;
        }

        const nameAttr = promptAST.header.getAttribute(PromptHeaderAttributes.name);
        if (!nameAttr) {
            return;
        }
        if (nameAttr.value.type === 'scalar' && nameAttr.value.value === newName) {
            return;
        }

        editor.setSelection(nameAttr.range);
        this.rewriteAttribute(model, newName, nameAttr.value.range);
    }
}
