/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';

import { mainWindow } from '@vswork/core/browser/window.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { marked } from '@vswork/core/common/marked/marked.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IMarkdownRendererService } from '@vswork/platform/markdown/browser/markdownRenderer.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { ExtensionStatusAction } from '../../../../src/contrib/extensions/browser/extensionsActions.js';
import { ExtensionHoverWidget } from '../../../../src/contrib/extensions/browser/extensionsWidgets.js';
import {
    ExtensionState,
    IExtension,
    IExtensionsWorkbenchService
} from '../../../../src/contrib/extensions/common/extensions.js';
import { IExtensionFeaturesManagementService } from '../../../../src/services/extensionManagement/common/extensionFeatures.js';
import { IExtensionRecommendationsService } from '../../../../src/services/extensionRecommendations/common/extensionRecommendations.js';

suite('ExtensionHoverWidget', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    function getHoverMarkdown(extension: Partial<IExtension>): IMarkdownString {
        const widget = disposables.add(
            new ExtensionHoverWidget(
                { position: () => 0, target: mainWindow.document.createElement('div') },
                { status: [] } as unknown as ExtensionStatusAction,
                { getExtensionRuntimeStatus: () => undefined } as unknown as IExtensionsWorkbenchService,
                { getAllAccessDataForExtension: () => new Map() } as unknown as IExtensionFeaturesManagementService,
                { setupManagedHover: () => ({ dispose: () => {} }) } as unknown as IHoverService,
                { getValue: () => 0 } as unknown as IConfigurationService,
                { getAllRecommendationsWithReason: () => ({}) } as unknown as IExtensionRecommendationsService,
                { getColorTheme: () => ({ getColor: () => undefined }) } as unknown as IThemeService,
                { isInsideWorkspace: () => false } as unknown as IWorkspaceContextService,
                new (class extends mock<IMarkdownRendererService>() {})()
            )
        );
        widget.extension = {
            identifier: { id: 'publisher.name' },
            displayName: 'Extension',
            version: '1.0.0',
            state: ExtensionState.Installed,
            ...extension
        } as IExtension;
        return (widget as unknown as { getHoverMarkdown(): IMarkdownString }).getHoverMarkdown();
    }

    function getLinks(markdown: IMarkdownString): string[] {
        return [...marked.parse(markdown.value, { async: false }).matchAll(/<a href="([^"]*)"/g)].map(
            (match) => match[1]
        );
    }

    const command = 'command:workbench.action.files.newUntitledFile?%5B%5D';

    test('does not link marketplace provided text', () => {
        const markdown = getHoverMarkdown({
            displayName: `Name <${command}> [x](${command})`,
            description: `Description <${command}> [x](${command})`,
            outdated: true,
            latestVersion: `2.0.0 <${command}>`
        });

        assert.deepStrictEqual(getLinks(markdown), []);
    });

    test('only links to web pages for extension sponsorship', () => {
        const links = (target: string) => getLinks(getHoverMarkdown({ publisherSponsorLink: URI.parse(target) }));

        assert.deepStrictEqual(
            [links('command:test.unregistered'), links('file:///sponsor'), links('https://sponsor.example/fund')],
            [[], [], ['https://sponsor.example/fund']]
        );
    });

    test('only links to web pages for verified publisher domains', () => {
        const links = (link: string) => getLinks(getHoverMarkdown({ publisherDomain: { verified: true, link } }));

        assert.deepStrictEqual(
            [links('command:test.unregistered'), links('https://'), links('http://publisher.example/about)us')],
            [[], [], ['http://publisher.example/about)us']]
        );
    });
});
