/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Delayer } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, DisposableMap, DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { autorun } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IMarkerData, IMarkerService } from '@vswork/platform/markers/common/markers.js';

import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IChatModeService } from '../../common/chatModes.js';
import { ICustomizationHarnessService } from '../../common/customizationHarnessService.js';
import { ILanguageModelsService } from '../../common/languageModels.js';
import { PromptBodyAutocompletion } from '../../common/promptSyntax/languageProviders/promptBodyAutocompletion.js';
import { PromptCodeActionProvider } from '../../common/promptSyntax/languageProviders/promptCodeActions.js';
import { PromptDocumentSemanticTokensProvider } from '../../common/promptSyntax/languageProviders/promptDocumentSemanticTokensProvider.js';
import { PromptHeaderAutocompletion } from '../../common/promptSyntax/languageProviders/promptHeaderAutocompletion.js';
import { PromptHeaderDefinitionProvider } from '../../common/promptSyntax/languageProviders/PromptHeaderDefinitionProvider.js';
import { PromptHoverProvider } from '../../common/promptSyntax/languageProviders/promptHovers.js';
import { PromptLinkProvider } from '../../common/promptSyntax/languageProviders/promptLinkProvider.js';
import { MARKERS_OWNER_ID, PromptValidator } from '../../common/promptSyntax/languageProviders/promptValidator.js';
import {
    ALL_PROMPTS_LANGUAGE_SELECTOR,
    getPromptsTypeForLanguageId,
    PromptsType
} from '../../common/promptSyntax/promptTypes.js';
import { IPromptsService } from '../../common/promptSyntax/service/promptsService.js';
import { ILanguageModelToolsService } from '../../common/tools/languageModelToolsService.js';

export class PromptLanguageFeaturesProvider extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'chat.promptLanguageFeatures';

    constructor(
        @ILanguageFeaturesService languageService: ILanguageFeaturesService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super();

        this._register(
            languageService.linkProvider.register(
                ALL_PROMPTS_LANGUAGE_SELECTOR,
                instantiationService.createInstance(PromptLinkProvider)
            )
        );
        this._register(
            languageService.completionProvider.register(
                ALL_PROMPTS_LANGUAGE_SELECTOR,
                instantiationService.createInstance(PromptBodyAutocompletion)
            )
        );
        this._register(
            languageService.completionProvider.register(
                ALL_PROMPTS_LANGUAGE_SELECTOR,
                instantiationService.createInstance(PromptHeaderAutocompletion)
            )
        );
        this._register(
            languageService.hoverProvider.register(
                ALL_PROMPTS_LANGUAGE_SELECTOR,
                instantiationService.createInstance(PromptHoverProvider)
            )
        );
        this._register(
            languageService.definitionProvider.register(
                ALL_PROMPTS_LANGUAGE_SELECTOR,
                instantiationService.createInstance(PromptHeaderDefinitionProvider)
            )
        );
        this._register(
            languageService.documentSemanticTokensProvider.register(
                ALL_PROMPTS_LANGUAGE_SELECTOR,
                instantiationService.createInstance(PromptDocumentSemanticTokensProvider)
            )
        );
        this._register(
            languageService.codeActionProvider.register(
                ALL_PROMPTS_LANGUAGE_SELECTOR,
                instantiationService.createInstance(PromptCodeActionProvider)
            )
        );

        this._register(instantiationService.createInstance(PromptValidatorContribution));
    }
}

/**
 * Tracks open code editors and validates prompt files that are visible in an editor.
 * Only emits markers for models that are currently open in an editor.
 */
class PromptValidatorContribution extends Disposable {
    private readonly validator: PromptValidator;
    private readonly localDisposables = this._register(new DisposableStore());

    constructor(
        @ICodeEditorService private readonly codeEditorService: ICodeEditorService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IMarkerService private readonly markerService: IMarkerService,
        @IPromptsService private readonly promptsService: IPromptsService,
        @ILanguageModelsService
        private readonly languageModelsService: ILanguageModelsService,
        @ILanguageModelToolsService
        private readonly languageModelToolsService: ILanguageModelToolsService,
        @IChatModeService private readonly chatModeService: IChatModeService,
        @ICustomizationHarnessService
        private readonly customizationHarnessService: ICustomizationHarnessService
    ) {
        super();
        this.validator = instantiationService.createInstance(PromptValidator);

        void this.updateRegistration();
    }

    async updateRegistration(): Promise<void> {
        this.localDisposables.clear();
        const trackers = new ResourceMap<ModelTracker>();
        this.localDisposables.add(
            toDisposable(() => {
                trackers.forEach((tracker) => tracker.dispose());
                trackers.clear();
            })
        );

        // Increment the ref count for a model, creating a tracker if needed
        const acquire = (editor: ICodeEditor): void => {
            const model = editor.getModel();
            if (!model) {
                return;
            }
            const promptType = getPromptsTypeForLanguageId(model.getLanguageId());
            if (promptType) {
                const existing = trackers.get(model.uri);
                if (existing) {
                    existing.refCount++;
                    return;
                }
                trackers.set(
                    model.uri,
                    new ModelTracker(model, promptType, this.validator, this.promptsService, this.markerService)
                );
            }
        };

        // Decrement the ref count, disposing the tracker when it reaches zero
        const release = (uri: URI): void => {
            const tracker = trackers.get(uri);
            if (tracker && --tracker.refCount === 0) {
                tracker.dispose();
                trackers.delete(uri);
            }
        };

        const perEditorDisposables = new DisposableMap<string, DisposableStore>();
        this.localDisposables.add(perEditorDisposables);

        const onCodeEditorAdd = (editor: ICodeEditor) => {
            acquire(editor);
            const store = new DisposableStore();
            // Track model changes within the editor (e.g. when a different file is opened in the same editor)
            store.add(
                editor.onDidChangeModel((e) => {
                    if (e.oldModelUrl) {
                        release(e.oldModelUrl);
                    }
                    acquire(editor);
                })
            );
            store.add(
                editor.onDidChangeModelLanguage((_e) => {
                    const model = editor.getModel();
                    if (model) {
                        release(model.uri);
                        acquire(editor);
                    }
                })
            );
            perEditorDisposables.set(editor.getId(), store);
        };

        // Track models from editors that are currently open
        for (const editor of this.codeEditorService.listCodeEditors()) {
            onCodeEditorAdd(editor);
        }

        // When an editor is added, start tracking its model
        this.localDisposables.add(
            this.codeEditorService.onCodeEditorAdd((editor: ICodeEditor) => {
                onCodeEditorAdd(editor);
            })
        );

        // When an editor is removed, clean up its per-editor listeners and release its model
        this.localDisposables.add(
            this.codeEditorService.onCodeEditorRemove((editor: ICodeEditor) => {
                perEditorDisposables.deleteAndDispose(editor.getId());
                const model = editor.getModel();
                if (model) {
                    release(model.uri);
                }
            })
        );

        const validateAll = (): void => trackers.forEach((tracker) => tracker.validate());
        const localModes = await this.chatModeService.getLocalModes();
        this.localDisposables.add(this.languageModelToolsService.onDidChangeTools(() => validateAll()));
        this.localDisposables.add(localModes.onDidChange(() => validateAll()));
        this.localDisposables.add(this.languageModelsService.onDidChangeLanguageModels(() => validateAll()));
        this.localDisposables.add(
            autorun((reader) => {
                this.customizationHarnessService.activeHarness.read(reader);
                for (const descriptor of this.customizationHarnessService.availableHarnesses.read(reader)) {
                    if (descriptor.itemProvider) {
                        reader.store.add(descriptor.itemProvider.onDidChange(() => validateAll()));
                    }
                }
                validateAll();
            })
        );
    }
}

class ModelTracker extends Disposable {
    public refCount = 1;
    private readonly delayer: Delayer<void>;

    constructor(
        private readonly textModel: ITextModel,
        private readonly promptType: PromptsType,
        private readonly validator: PromptValidator,
        private readonly promptsService: IPromptsService,
        private readonly markerService: IMarkerService
    ) {
        super();
        this.delayer = this._register(new Delayer<void>(200));
        this._register(textModel.onDidChangeContent(() => this.validate()));
        this.validate();
    }

    public validate(): void {
        this.delayer
            .trigger(async () => {
                const markers: IMarkerData[] = [];
                const ast = this.promptsService.getParsedPromptFile(this.textModel);
                await this.validator.validate(ast, this.promptType, (m) => markers.push(m));
                if (!this._store.isDisposed) {
                    this.markerService.changeOne(MARKERS_OWNER_ID, this.textModel.uri, markers);
                }
            })
            ?.catch(onUnexpectedError);
    }

    public override dispose() {
        this.markerService.remove(MARKERS_OWNER_ID, [this.textModel.uri]);
        super.dispose();
    }
}
