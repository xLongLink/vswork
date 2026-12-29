/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Color } from '@vswork/core/common/color.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { autorunHandleChanges, recordChanges, waitForState } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ILanguageConfigurationService } from '@vswork/editor/common/languages/languageConfigurationRegistry.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { TokenizationTextModelPart } from '@vswork/editor/common/model/tokens/tokenizationTextModelPart.js';
import { TokenUpdate } from '@vswork/editor/common/model/tokens/treeSitter/tokenStore.js';
import { TreeSitterSyntaxTokenBackend } from '@vswork/editor/common/model/tokens/treeSitter/treeSitterSyntaxTokenBackend.js';
import { TreeSitterTokenizationImpl } from '@vswork/editor/common/model/tokens/treeSitter/treeSitterTokenizationImpl.js';
import { TreeParseUpdateEvent, TreeSitterTree } from '@vswork/editor/common/model/tokens/treeSitter/treeSitterTree.js';
import { LanguageService } from '@vswork/editor/common/services/languageService.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ModelService } from '@vswork/editor/common/services/modelService.js';
import { ITextResourcePropertiesService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { ITreeSitterLibraryService } from '@vswork/editor/common/services/treeSitter/treeSitterLibraryService.js';
import { ITreeSitterThemeService } from '@vswork/editor/common/services/treeSitter/treeSitterThemeService.js';
import { TestLanguageConfigurationService } from '@vswork/editor/tests/common/modes/testLanguageConfigurationService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import {
    ClassifiedEvent,
    IGDPRProperty,
    OmitMetadata,
    StrictPropertyCheck
} from '@vswork/platform/telemetry/common/gdprTypings.js';
import { ITelemetryData, ITelemetryService, TelemetryLevel } from '@vswork/platform/telemetry/common/telemetry.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestDialogService } from '@vswork/platform/tests/dialogs/common/testDialogService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { TestColorTheme, TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { ProbeScope, TokenStyle } from '@vswork/platform/theme/common/tokenClassificationRegistry.js';
import { IUndoRedoService } from '@vswork/platform/undoRedo/common/undoRedo.js';
import { UndoRedoService } from '@vswork/platform/undoRedo/common/undoRedoService.js';

import { TextMateThemingRuleDefinitions } from '../../src/services/themes/common/colorThemeData.js';
import { TreeSitterLibraryService } from '../../src/services/treeSitter/browser/treeSitterLibraryService.js';
import { TreeSitterThemeService } from '../../src/services/treeSitter/browser/treeSitterThemeService.js';
import { TestTextResourcePropertiesService } from '../common/workbenchTestServices.js';
import { TestIPCFileSystemProvider } from './workbenchTestServices.js';

class MockTelemetryService implements ITelemetryService {
    _serviceBrand: undefined;
    telemetryLevel: TelemetryLevel = TelemetryLevel.NONE;
    sessionId: string = '';
    machineId: string = '';
    sqmId: string = '';
    devDeviceId: string = '';
    firstSessionDate: string = '';
    sendErrorTelemetry: boolean = false;
    publicLog(_eventName: string, _data?: ITelemetryData): void {}
    publicLog2<E extends ClassifiedEvent<OmitMetadata<T>> = never, T extends IGDPRProperty = never>(
        _eventName: string,
        _data?: StrictPropertyCheck<T, E>
    ): void {}
    publicLogError(_errorEventName: string, _data?: ITelemetryData): void {}
    publicLogError2<E extends ClassifiedEvent<OmitMetadata<T>> = never, T extends IGDPRProperty = never>(
        _eventName: string,
        _data?: StrictPropertyCheck<T, E>
    ): void {}
    setExperimentProperty(_name: string, _value: string): void {}
    setCommonProperty(_name: string, _value: string): void {}
}

class TestTreeSitterColorTheme extends TestColorTheme {
    public resolveScopes(_scopes: ProbeScope[], _definitions?: TextMateThemingRuleDefinitions): TokenStyle | undefined {
        return new TokenStyle(Color.red, undefined, undefined, undefined, undefined);
    }
    public getTokenColorIndex(): { get: () => number } {
        return { get: () => 10 };
    }
}

suite('Tree Sitter TokenizationFeature', function () {
    let instantiationService: TestInstantiationService;
    let modelService: IModelService;
    let fileService: IFileService;
    let textResourcePropertiesService: ITextResourcePropertiesService;
    let languageConfigurationService: ILanguageConfigurationService;
    let telemetryService: ITelemetryService;
    let logService: ILogService;
    let configurationService: IConfigurationService;
    let themeService: IThemeService;
    let languageService: ILanguageService;
    let environmentService: IEnvironmentService;

    let disposables: DisposableStore;

    setup(() => {
        disposables = new DisposableStore();
        instantiationService = disposables.add(new TestInstantiationService());

        telemetryService = new MockTelemetryService();
        logService = new NullLogService();
        configurationService = new TestConfigurationService({
            'editor.experimental.preferTreeSitter.typescript': true
        });
        themeService = new TestThemeService(new TestTreeSitterColorTheme());
        environmentService = {} as IEnvironmentService;

        instantiationService.set(IEnvironmentService, environmentService);
        instantiationService.set(IConfigurationService, configurationService);
        instantiationService.set(ILogService, logService);
        instantiationService.set(ITelemetryService, telemetryService);
        languageService = disposables.add(instantiationService.createInstance(LanguageService));
        instantiationService.set(ILanguageService, languageService);
        instantiationService.set(IThemeService, themeService);
        textResourcePropertiesService = instantiationService.createInstance(TestTextResourcePropertiesService);
        instantiationService.set(ITextResourcePropertiesService, textResourcePropertiesService);
        languageConfigurationService = disposables.add(
            instantiationService.createInstance(TestLanguageConfigurationService)
        );
        instantiationService.set(ILanguageConfigurationService, languageConfigurationService);

        fileService = disposables.add(instantiationService.createInstance(FileService));
        const fileSystemProvider = new TestIPCFileSystemProvider();
        disposables.add(fileService.registerProvider(Schemas.file, fileSystemProvider));
        instantiationService.set(IFileService, fileService);

        const libraryService = disposables.add(instantiationService.createInstance(TreeSitterLibraryService));
        libraryService.isTest = true;
        instantiationService.set(ITreeSitterLibraryService, libraryService);

        instantiationService.set(ITreeSitterThemeService, instantiationService.createInstance(TreeSitterThemeService));

        const dialogService = new TestDialogService();
        const notificationService = new TestNotificationService();
        const undoRedoService = new UndoRedoService(dialogService, notificationService);
        instantiationService.set(IUndoRedoService, undoRedoService);
        modelService = new ModelService(
            configurationService,
            textResourcePropertiesService,
            undoRedoService,
            instantiationService
        );
        instantiationService.set(IModelService, modelService);
    });

    teardown(() => {
        disposables.dispose();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    function tokensContentSize(tokens: TokenUpdate[]) {
        return tokens[tokens.length - 1].startOffsetInclusive + tokens[tokens.length - 1].length;
    }

    let nameNumber = 1;
    async function getModelAndPrepTree(
        content: string
    ): Promise<{ model: ITextModel; treeSitterTree: TreeSitterTree; tokenizationImpl: TreeSitterTokenizationImpl }> {
        const model = disposables.add(
            modelService.createModel(
                content,
                { languageId: 'typescript', onDidChange: Event.None },
                URI.file(`file${nameNumber++}.ts`)
            )
        );
        const treeSitterTreeObs = disposables.add(
            (model.tokenization as TokenizationTextModelPart).tokens.get() as TreeSitterSyntaxTokenBackend
        ).tree;
        const tokenizationImplObs = disposables.add(
            (model.tokenization as TokenizationTextModelPart).tokens.get() as TreeSitterSyntaxTokenBackend
        ).tokenizationImpl;
        const treeSitterTree = treeSitterTreeObs.get() ?? (await waitForState(treeSitterTreeObs));
        if (!treeSitterTree.tree.get()) {
            await waitForState(treeSitterTree.tree);
        }
        const tokenizationImpl = tokenizationImplObs.get() ?? (await waitForState(tokenizationImplObs));

        assert.ok(treeSitterTree);
        return { model, treeSitterTree, tokenizationImpl };
    }

    function verifyTokens(tokens: TokenUpdate[] | undefined) {
        assert.ok(tokens);
        for (let i = 1; i < tokens.length; i++) {
            const previousToken: TokenUpdate = tokens[i - 1];
            const token: TokenUpdate = tokens[i];
            assert.deepStrictEqual(
                previousToken.startOffsetInclusive + previousToken.length,
                token.startOffsetInclusive
            );
        }
    }

    test('Three changes come back to back ', async () => {
        const content = `/**
**/
class x {
}




class y {
}`;
        const { model, treeSitterTree } = await getModelAndPrepTree(content);

        let updateListener: IDisposable | undefined;
        const changePromise = new Promise<TreeParseUpdateEvent | undefined>((resolve) => {
            updateListener = autorunHandleChanges(
                { owner: this, changeTracker: recordChanges({ tree: treeSitterTree.tree }) },
                (reader, ctx) => {
                    const changeEvent = ctx.changes.at(0)?.change;
                    if (changeEvent) {
                        resolve(changeEvent);
                    }
                }
            );
        });

        const edit1 = new Promise<void>((resolve) => {
            model.applyEdits([{ range: new Range(7, 1, 8, 1), text: '' }]);
            resolve();
        });
        const edit2 = new Promise<void>((resolve) => {
            model.applyEdits([{ range: new Range(6, 1, 7, 1), text: '' }]);
            resolve();
        });
        const edit3 = new Promise<void>((resolve) => {
            model.applyEdits([{ range: new Range(5, 1, 6, 1), text: '' }]);
            resolve();
        });
        const edits = Promise.all([edit1, edit2, edit3]);
        const change = await changePromise;
        await edits;
        assert.ok(change);

        assert.strictEqual(change.versionId, 4);
        assert.strictEqual(change.ranges[0].newRangeStartOffset, 0);
        assert.strictEqual(change.ranges[0].newRangeEndOffset, 32);
        assert.strictEqual(change.ranges[0].newRange.startLineNumber, 1);
        assert.strictEqual(change.ranges[0].newRange.endLineNumber, 7);

        updateListener?.dispose();
        modelService.destroyModel(model.uri);
    });

    test('File single line file', async () => {
        const content = `console.log('x');`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 1, 18), 0, 17);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 9);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('File with new lines at beginning and end', async () => {
        const content = `
console.log('x');
`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 3, 1), 0, 19);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 11);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('File with new lines at beginning and end \\r\\n', async () => {
        const content = `\r\nconsole.log('x');\r\n`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 3, 1), 0, 21);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 11);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('File with empty lines in the middle', async () => {
        const content = `
console.log('x');

console.log('7');
`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 5, 1), 0, 38);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 21);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('File with empty lines in the middle \\r\\n', async () => {
        const content = `\r\nconsole.log('x');\r\n\r\nconsole.log('7');\r\n`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 5, 1), 0, 42);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 21);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('File with non-empty lines that match no scopes', async () => {
        const content = `console.log('x');
;
{
}
`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 5, 1), 0, 24);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 16);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('File with non-empty lines that match no scopes \\r\\n', async () => {
        const content = `console.log('x');\r\n;\r\n{\r\n}\r\n`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 5, 1), 0, 28);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 16);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('File with tree-sitter token that spans multiple lines', async () => {
        const content = `/**
**/

console.log('x');

`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 6, 1), 0, 28);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 12);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('File with tree-sitter token that spans multiple lines \\r\\n', async () => {
        const content = `/**\r\n**/\r\n\r\nconsole.log('x');\r\n\r\n`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 6, 1), 0, 33);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 12);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('File with tabs', async () => {
        const content = `function x() {
	return true;
}

class Y {
	private z = false;
}`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 7, 1), 0, 63);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 30);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('File with tabs \\r\\n', async () => {
        const content = 'function x() {\r\n\treturn true;\r\n}\r\n\r\nclass Y {\r\n\tprivate z = false;\r\n}';
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 7, 1), 0, 69);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 30);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('Template string', async () => {
        const content = '`t ${6}`';
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 1, 8), 0, 8);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 6);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });

    test('Many nested scopes', async () => {
        const content = `y = new x(ttt({
	message: '{0} i\\n\\n [commandName]({1}).',
	args: ['Test', \`command:\${openSettingsCommand}?\${encodeURIComponent('["SettingName"]')}\`],
	// To make sure the translators don't break the link
	comment: ["{Locked=']({'}"]
}));`;
        const { model, tokenizationImpl } = await getModelAndPrepTree(content);
        const tokens = tokenizationImpl.getTokensInRange(new Range(1, 1, 6, 5), 0, 238);
        verifyTokens(tokens);
        assert.deepStrictEqual(tokens?.length, 65);
        assert.deepStrictEqual(tokensContentSize(tokens), content.length);
        modelService.destroyModel(model.uri);
    });
});
