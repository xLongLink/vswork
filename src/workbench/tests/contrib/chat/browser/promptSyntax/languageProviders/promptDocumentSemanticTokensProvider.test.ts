/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { observableValue } from '@vswork/core/common/observable.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { SemanticTokens } from '@vswork/editor/common/languages.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { createTextModel } from '@vswork/editor/tests/common/testTextModel.js';

import {
    ICustomizationHarnessService,
    IHarnessDescriptor
} from '../../../../../../src/contrib/chat/common/customizationHarnessService.js';
import { PromptDocumentSemanticTokensProvider } from '../../../../../../src/contrib/chat/common/promptSyntax/languageProviders/promptDocumentSemanticTokensProvider.js';
import { PromptFileParser } from '../../../../../../src/contrib/chat/common/promptSyntax/promptFileParser.js';
import {
    getLanguageIdForPromptsType,
    PromptsType,
    Target
} from '../../../../../../src/contrib/chat/common/promptSyntax/promptTypes.js';
import { IPromptsService } from '../../../../../../src/contrib/chat/common/promptSyntax/service/promptsService.js';

suite('PromptDocumentSemanticTokensProvider', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('fires when the active harness target can change', () => {
        const localHarness: IHarnessDescriptor = { id: 'local', label: 'Local', icon: ThemeIcon.fromId('local') };
        const copilotHarness: IHarnessDescriptor = {
            id: 'copilot',
            label: 'Copilot',
            icon: ThemeIcon.fromId('copilot')
        };
        const activeHarness = observableValue('activeHarness', localHarness.id);
        const availableHarnesses = observableValue<readonly IHarnessDescriptor[]>('availableHarnesses', [localHarness]);
        const harnessService = new (class extends mock<ICustomizationHarnessService>() {
            override readonly activeSessionResource = observableValue(
                'activeSessionResource',
                URI.parse('local:/session')
            );
            override readonly activeHarness = activeHarness;
            override readonly availableHarnesses = availableHarnesses;
            override getActiveDescriptor(): IHarnessDescriptor {
                return (
                    this.availableHarnesses.get().find((harness) => harness.id === this.activeHarness.get()) ??
                    localHarness
                );
            }
        })();
        const provider = new PromptDocumentSemanticTokensProvider(
            new (class extends mock<IPromptsService>() {})(),
            harnessService
        );
        let changeCount = 0;
        disposables.add(provider.onDidChange(() => changeCount++));

        availableHarnesses.set([localHarness, copilotHarness], undefined);
        activeHarness.set(copilotHarness.id, undefined);

        assert.strictEqual(changeCount, 2);
    });

    test('provides semantic tokens for github-copilot placeholders', () => {
        const parser = new PromptFileParser();
        const promptsService = new (class extends mock<IPromptsService>() {
            override getParsedPromptFile(model: ITextModel) {
                return parser.parse(model.uri, model.getValue());
            }
        })();
        const harnessService = new (class extends mock<ICustomizationHarnessService>() {
            override readonly activeHarness = observableValue('activeHarness', 'copilot');
            override readonly availableHarnesses = observableValue<readonly IHarnessDescriptor[]>(
                'availableHarnesses',
                []
            );
            override getActiveDescriptor(): IHarnessDescriptor {
                return {
                    id: 'copilot',
                    label: 'Copilot',
                    icon: ThemeIcon.fromId('copilot'),
                    customAgentTarget: Target.GitHubCopilot
                };
            }
        })();
        const provider = new PromptDocumentSemanticTokensProvider(promptsService, harnessService);
        const model = disposables.add(
            createTextModel(
                ['---', 'description: Test', '---', '', 'Use {{cwd}}.'].join('\n'),
                getLanguageIdForPromptsType(PromptsType.agent)
            )
        );

        const result = provider.provideDocumentSemanticTokens(model, null, CancellationToken.None) as
            SemanticTokens | undefined;

        assert.deepStrictEqual(result ? Array.from(result.data) : undefined, [4, 4, 7, 0, 0]);
    });
});
