/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mainWindow } from '@vswork/core/browser/window.js';
import { streamToBuffer, VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { escapeDoubleQuotes, escapeMarkdownSyntaxTokens, MarkdownString } from '@vswork/core/common/htmlContent.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { escape } from '@vswork/core/common/strings.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IRequestService } from '@vswork/platform/request/common/request.js';
import { IURLHandler, IURLService } from '@vswork/platform/url/common/url.js';

import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IHostService } from '../../../../services/host/browser/host.js';
import { getCleanPromptName } from '../../common/promptSyntax/config/promptFileLocations.js';
import { PromptsType } from '../../common/promptSyntax/promptTypes.js';
import { askForPromptFileName } from './pickers/askForPromptName.js';
import { askForPromptSourceFolder } from './pickers/askForPromptSourceFolder.js';

// example URL: code-oss:chat-prompt/install?url=https://gist.githubusercontent.com/aeschli/43fe78babd5635f062aef0195a476aad/raw/dfd71f60058a4dd25f584b55de3e20f5fd580e63/filterEvenNumbers.prompt.md

export class PromptUrlHandler extends Disposable implements IWorkbenchContribution, IURLHandler {
    static readonly ID = 'workbench.contrib.promptUrlHandler';

    constructor(
        @IURLService urlService: IURLService,
        @INotificationService
        private readonly notificationService: INotificationService,
        @IRequestService private readonly requestService: IRequestService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IFileService private readonly fileService: IFileService,
        @IOpenerService private readonly openerService: IOpenerService,
        @ILogService private readonly logService: ILogService,
        @IDialogService private readonly dialogService: IDialogService,

        @IHostService private readonly hostService: IHostService
    ) {
        super();
        this._register(urlService.registerHandler(this));
    }

    async handleURL(uri: URI): Promise<boolean> {
        let promptType: PromptsType | undefined;
        switch (uri.path) {
            case 'chat-prompt/install':
                promptType = PromptsType.prompt;
                break;
            case 'chat-instructions/install':
                promptType = PromptsType.instructions;
                break;
            case 'chat-mode/install':
            case 'chat-agent/install':
                promptType = PromptsType.agent;
                break;
            default:
                return false;
        }

        try {
            const query = decodeURIComponent(uri.query);
            if (!query || !query.startsWith('url=')) {
                return true;
            }

            const urlString = query.substring(4);
            const url = URI.parse(urlString);
            if (url.scheme !== Schemas.https && url.scheme !== Schemas.http) {
                this.logService.error(`[PromptUrlHandler] Invalid URL: ${urlString}`);
                return true;
            }

            await this.hostService.focus(mainWindow);

            if (await this.shouldBlockInstall(promptType, urlString)) {
                return true;
            }

            const result = await this.requestService.request(
                { type: 'GET', url: urlString, callSite: 'promptUrlHandler.resolveUrl' },
                CancellationToken.None
            );
            if (result.res.statusCode !== 200) {
                this.logService.error(`[PromptUrlHandler] Failed to fetch URL: ${urlString}`);
                this.notificationService.error(localize('failed', 'Failed to fetch URL: {0}', urlString));
                return true;
            }

            const responseData = (await streamToBuffer(result.stream)).toString();

            const newFolder = await this.instantiationService.invokeFunction(askForPromptSourceFolder, promptType);
            if (!newFolder) {
                return true;
            }

            const newName = await this.instantiationService.invokeFunction(
                askForPromptFileName,
                promptType,
                newFolder.uri,
                getCleanPromptName(url)
            );
            if (!newName) {
                return true;
            }

            const promptUri = URI.joinPath(newFolder.uri, newName);

            await this.fileService.createFolder(newFolder.uri);
            await this.fileService.createFile(promptUri, VSBuffer.fromString(responseData));

            await this.openerService.open(promptUri);
            return true;
        } catch (error) {
            this.logService.error(`Error handling prompt URL ${uri.toString()}`, error);
            return true;
        }
    }

    private async shouldBlockInstall(promptType: PromptsType, urlString: string): Promise<boolean> {
        // Show the string that is actually requested: `URI.toString()` reserializes and can move the authority delimiter.
        let uriLabel = urlString;
        if (uriLabel.length > 50) {
            uriLabel = `${uriLabel.substring(0, 35)}...${uriLabel.substring(uriLabel.length - 15)}`;
        }

        // The label is truncated in the middle, so the full URL is kept in `title`. Both are attacker-controlled: escape them.
        const uriAttribute = escapeDoubleQuotes(escape(urlString));
        const uriText = escapeMarkdownSyntaxTokens(escape(uriLabel));
        const detail = new MarkdownString('', { supportHtml: true });
        detail.appendMarkdown(
            localize(
                'confirmOpenDetail2',
                'This will access {0}.\n\n',
                `<a href="${uriAttribute}" title="${uriAttribute}">${uriText}</a>`
            )
        );
        detail.appendMarkdown(
            localize(
                'confirmOpenDetail3',
                "If you did not initiate this request, it may represent an attempted attack on your system. Unless you took an explicit action to initiate this request, you should press 'No'"
            )
        );

        let message: string;
        switch (promptType) {
            case PromptsType.prompt:
                message = localize(
                    'confirmInstallPrompt',
                    'An external application wants to create a prompt file with content from a URL. Do you want to continue by selecting a destination folder and name?'
                );
                break;
            case PromptsType.instructions:
                message = localize(
                    'confirmInstallInstructions',
                    'An external application wants to create an instructions file with content from a URL. Do you want to continue by selecting a destination folder and name?'
                );
                break;
            default:
                message = localize(
                    'confirmInstallAgent',
                    'An external application wants to create a custom agent with content from a URL. Do you want to continue by selecting a destination folder and name?'
                );
                break;
        }

        const { confirmed } = await this.dialogService.confirm({
            type: 'warning',
            primaryButton: localize({ key: 'yesButton', comment: ['&& denotes a mnemonic'] }, '&&Yes'),
            cancelButton: localize('noButton', 'No'),
            message,
            custom: { markdownDetails: [{ markdown: detail }] }
        });

        return !confirmed;
    }
}
