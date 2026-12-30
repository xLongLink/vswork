/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ILanguageConfigurationService } from '@vswork/editor/common/languages/languageConfigurationRegistry.js';
import { TextModel } from '@vswork/editor/common/model/textModel.js';
import { SnippetController2 } from '@vswork/editor/contrib/snippet/browser/snippetController2.js';
import {
    createCodeEditorServices,
    instantiateTestCodeEditor,
    ITestCodeEditor
} from '@vswork/editor/tests/browser/testCodeEditor.js';
import { TestLanguageConfigurationService } from '@vswork/editor/tests/common/modes/testLanguageConfigurationService.js';
import { instantiateTextModel } from '@vswork/editor/tests/common/testTextModel.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { IQuickInputService, IQuickPickItem, QuickPickInput } from '@vswork/platform/quickinput/common/quickInput.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { ApplyFileSnippetAction } from '../../../../src/contrib/snippets/browser/commands/fileTemplateSnippets.js';
import { ISnippetsService } from '../../../../src/contrib/snippets/browser/snippets.js';
import { Snippet, SnippetSource } from '../../../../src/contrib/snippets/browser/snippetsFile.js';
import { IEditorService } from '../../../../src/services/editor/common/editorService.js';

suite('ApplyFileSnippetAction', () => {
    let disposables: DisposableStore;
    let instantiationService: TestInstantiationService;
    let model: TextModel;
    let editor: ITestCodeEditor;

    setup(() => {
        disposables = new DisposableStore();

        const langConfigService = disposables.add(new TestLanguageConfigurationService());
        disposables.add(
            langConfigService.register('csharp', { comments: { lineComment: '//', blockComment: ['/*', '*/'] } })
        );

        const services = new ServiceCollection([ILanguageConfigurationService, langConfigService]);
        instantiationService = createCodeEditorServices(disposables, services);

        const langService = instantiationService.get(ILanguageService);
        disposables.add(langService.registerLanguage({ id: 'csharp', extensions: ['.cs'] }));

        model = disposables.add(
            instantiateTextModel(instantiationService, '', null, {}, URI.parse('untitled:Untitled-1'))
        );
        editor = disposables.add(instantiateTestCodeEditor(instantiationService, model));
        editor.registerAndInstantiateContribution(SnippetController2.ID, SnippetController2);

        instantiationService.stub(
            ISnippetsService,
            new (class extends mock<ISnippetsService>() {
                override getSnippets() {
                    return asPromise(() => {
                        return [
                            new Snippet(
                                true,
                                ['csharp'],
                                'comment template',
                                'comment template',
                                'comment template',
                                '$BLOCK_COMMENT_START block $BLOCK_COMMENT_END\n$LINE_COMMENT line',
                                'user',
                                SnippetSource.User,
                                generateUuid()
                            )
                        ];
                    });
                }
            })()
        );

        instantiationService.stub(
            IQuickInputService,
            new (class extends mock<IQuickInputService>() {
                override async pick<T extends IQuickPickItem>(
                    picks: Promise<QuickPickInput<T>[]> | QuickPickInput<T>[]
                ): Promise<T | undefined> {
                    const resolved = Array.isArray(picks) ? picks : await picks;
                    return resolved.find((p) => p.type !== 'separator');
                }
            })()
        );

        instantiationService.stub(
            IEditorService,
            new (class extends mock<IEditorService>() {
                override activeTextEditorControl = editor;
            })()
        );
    });

    teardown(() => {
        disposables.dispose();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    test('resolves comment variables using selected file template language', async () => {
        await instantiationService.invokeFunction((accessor) => new ApplyFileSnippetAction().run(accessor));
        assert.strictEqual(model.getValue(), '/* block */\n// line');
    });
});
