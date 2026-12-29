/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { URI } from '@vswork/core/common/uri.js';
import { ILink, ILinksList, LinkProvider } from '@vswork/editor/common/languages.js';
import { ITextModel } from '@vswork/editor/common/model.js';

import { IPathService } from '../../../../../services/path/common/pathService.js';
import { isPromptFileTildePath } from '../promptFileParser.js';
import { IPromptsService } from '../service/promptsService.js';

/**
 * Provides link references for prompt files.
 */
export class PromptLinkProvider implements LinkProvider {
    constructor(
        @IPromptsService private readonly promptsService: IPromptsService,
        @IPathService private readonly pathService: IPathService
    ) {}

    /**
     * Provide list of links for the provided text model.
     */
    public async provideLinks(model: ITextModel, _token: CancellationToken): Promise<ILinksList | undefined> {
        const promptAST = this.promptsService.getParsedPromptFile(model);
        if (!promptAST.body) {
            return;
        }
        const links: ILink[] = [];
        let userHome: URI | undefined;
        for (const ref of promptAST.body.fileReferences) {
            const isTildePath = isPromptFileTildePath(ref.content);
            if (ref.isMarkdownLink && !isTildePath) {
                continue;
            }
            if (isTildePath) {
                userHome ??= await this.pathService.userHome();
            }
            const url = promptAST.body.resolveFilePath(ref.content, userHome);
            if (url) {
                links.push({ range: ref.range, url });
            }
        }
        return { links };
    }
}
