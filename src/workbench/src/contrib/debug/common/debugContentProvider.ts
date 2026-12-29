/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { ErrorNoTelemetry, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { URI as uri } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { EditOperation } from '@vswork/editor/common/core/editOperation.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { PLAINTEXT_LANGUAGE_ID } from '@vswork/editor/common/languages/modesRegistry.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IEditorWorkerService } from '@vswork/editor/common/services/editorWorker.js';
import { getMimeTypes } from '@vswork/editor/common/services/languagesAssociations.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelContentProvider, ITextModelService } from '@vswork/editor/common/services/resolverService.js';

import { IWorkbenchContribution } from '../../../common/contributions.js';
import { DEBUG_SCHEME, IDebugService, IDebugSession } from './debug.js';
import { Source } from './debugSource.js';

/**
 * Debug URI format
 *
 * a debug URI represents a Source object and the debug session where the Source comes from.
 *
 *       debug:arbitrary_path?session=123e4567-e89b-12d3-a456-426655440000&ref=1016
 *       \___/ \____________/ \__________________________________________/ \______/
 *         |          |                             |                          |
 *      scheme   source.path                    session id            source.reference
 *
 * the arbitrary_path and the session id are encoded with 'encodeURIComponent'
 *
 */
export class DebugContentProvider extends Disposable implements IWorkbenchContribution, ITextModelContentProvider {
    static readonly ID = 'workbench.contrib.debugContentProvider';

    private static INSTANCE: DebugContentProvider;

    private readonly pendingUpdates = new Map<string, CancellationTokenSource>();

    constructor(
        @ITextModelService textModelResolverService: ITextModelService,
        @IDebugService private readonly debugService: IDebugService,
        @IModelService private readonly modelService: IModelService,
        @ILanguageService private readonly languageService: ILanguageService,
        @IEditorWorkerService
        private readonly editorWorkerService: IEditorWorkerService
    ) {
        super();
        this._store.add(textModelResolverService.registerTextModelContentProvider(DEBUG_SCHEME, this));
        DebugContentProvider.INSTANCE = this;
    }

    override dispose(): void {
        this.pendingUpdates.forEach((cancellationSource) => cancellationSource.dispose(true));
        this.pendingUpdates.clear();
        super.dispose();
    }

    provideTextContent(resource: uri): Promise<ITextModel> | null {
        return this.createOrUpdateContentModel(resource, true);
    }

    /**
     * Reload the model content of the given resource.
     * If there is no model for the given resource, this method does nothing.
     */
    static refreshDebugContent(resource: uri): void {
        DebugContentProvider.INSTANCE?.createOrUpdateContentModel(resource, false)?.catch(onUnexpectedError);
    }

    /**
     * Create or reload the model content of the given resource.
     */
    private createOrUpdateContentModel(resource: uri, createIfNotExists: boolean): Promise<ITextModel> | null {
        const model = this.modelService.getModel(resource);
        if (!model && !createIfNotExists) {
            // nothing to do
            return null;
        }

        let session: IDebugSession | undefined;

        if (resource.query) {
            const data = Source.getEncodedDebugData(resource);
            session = this.debugService.getModel().getSession(data.sessionId);
        }

        if (!session) {
            // fallback: use focused session
            session = this.debugService.getViewModel().focusedSession;
        }

        if (!session) {
            return Promise.reject(
                new ErrorNoTelemetry(localize('unable', 'Unable to resolve the resource without a debug session'))
            );
        }
        const createErrModel = (errMsg?: string) => {
            this.debugService.sourceIsNotAvailable(resource);
            const languageSelection = this.languageService.createById(PLAINTEXT_LANGUAGE_ID);
            const message = errMsg
                ? localize('canNotResolveSourceWithError', "Could not load source '{0}': {1}.", resource.path, errMsg)
                : localize('canNotResolveSource', "Could not load source '{0}'.", resource.path);
            return this.modelService.createModel(message, languageSelection, resource);
        };

        const myToken = new CancellationTokenSource();
        if (model) {
            this.pendingUpdates.get(model.id)?.dispose(true);
            this.pendingUpdates.set(model.id, myToken);
        }
        const isCurrent = () => !myToken.token.isCancellationRequested && !model?.isDisposed();

        return session
            .loadSource(resource)
            .then(
                (response) => {
                    if (model && !isCurrent()) {
                        return model;
                    }

                    if (response && response.body) {
                        if (model) {
                            const newContent = response.body.content;

                            // update text model
                            return this.editorWorkerService
                                .computeMoreMinimalEdits(model.uri, [
                                    { text: newContent, range: model.getFullModelRange() }
                                ])
                                .then((edits) => {
                                    if (isCurrent() && edits && edits.length > 0) {
                                        // use the evil-edit as these models show in readonly-editor only
                                        model.applyEdits(
                                            edits.map((edit) =>
                                                EditOperation.replace(Range.lift(edit.range), edit.text)
                                            )
                                        );
                                    }
                                    return model;
                                });
                        } else {
                            // create text model
                            const mime = response.body.mimeType || getMimeTypes(resource)[0];
                            const languageSelection = this.languageService.createByMimeType(mime);
                            return this.modelService.createModel(response.body.content, languageSelection, resource);
                        }
                    }

                    return createErrModel();
                },
                (err: DebugProtocol.ErrorResponse) => (model && !isCurrent() ? model : createErrModel(err.message))
            )
            .finally(() => {
                if (model && this.pendingUpdates.get(model.id) === myToken) {
                    this.pendingUpdates.delete(model.id);
                }
                myToken.dispose();
            });
    }
}
