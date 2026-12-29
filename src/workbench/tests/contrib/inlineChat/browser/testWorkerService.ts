import { disposableTimeout } from '@vswork/core/common/async.js';
import { DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { assertType } from '@vswork/core/common/types.js';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { LineRange } from '@vswork/editor/common/core/ranges/lineRange.js';
import { IDocumentDiff, IDocumentDiffProviderOptions } from '@vswork/editor/common/diff/documentDiffProvider.js';
import { MovedText } from '@vswork/editor/common/diff/linesDiffComputer.js';
import { DetailedLineRangeMapping, LineRangeMapping, RangeMapping } from '@vswork/editor/common/diff/rangeMapping.js';
import { TextEdit } from '@vswork/editor/common/languages.js';
import { EditorWorker } from '@vswork/editor/common/services/editorWebWorker.js';
import { DiffAlgorithmName, IEditorWorkerService, ILineChange } from '@vswork/editor/common/services/editorWorker.js';
import { IModelService } from '@vswork/editor/common/services/model.js';

export class TestWorkerService extends mock<IEditorWorkerService>() implements IDisposable {
    private readonly _store = new DisposableStore();
    private readonly _worker = this._store.add(new EditorWorker());

    constructor(@IModelService private readonly _modelService: IModelService) {
        super();
    }

    dispose(): void {
        this._store.dispose();
    }
    override computeMoreMinimalEdits(
        _resource: URI,
        _edits: TextEdit[] | null | undefined,
        _pretty?: boolean
    ): Promise<TextEdit[] | undefined> {
        return Promise.resolve(undefined);
    }

    override async computeDiff(
        original: URI,
        modified: URI,
        options: IDocumentDiffProviderOptions,
        algorithm: DiffAlgorithmName
    ): Promise<IDocumentDiff | null> {
        await new Promise<void>((resolve) => {
            disposableTimeout(() => resolve(), 0, this._store);
        });
        if (this._store.isDisposed) {
            return null;
        }

        const originalModel = this._modelService.getModel(original);
        const modifiedModel = this._modelService.getModel(modified);

        assertType(originalModel);
        assertType(modifiedModel);

        this._worker.$acceptNewModel({
            url: originalModel.uri.toString(),
            versionId: originalModel.getVersionId(),
            lines: originalModel.getLinesContent(),
            EOL: originalModel.getEOL()
        });

        this._worker.$acceptNewModel({
            url: modifiedModel.uri.toString(),
            versionId: modifiedModel.getVersionId(),
            lines: modifiedModel.getLinesContent(),
            EOL: modifiedModel.getEOL()
        });

        const result = await this._worker.$computeDiff(
            originalModel.uri.toString(),
            modifiedModel.uri.toString(),
            options,
            algorithm
        );
        if (!result) {
            return result;
        }
        // Convert from space efficient JSON data to rich objects.
        const diff: IDocumentDiff = {
            identical: result.identical,
            quitEarly: result.quitEarly,
            changes: toLineRangeMappings(result.changes),
            moves: result.moves.map(
                (m) =>
                    new MovedText(
                        new LineRangeMapping(new LineRange(m[0], m[1]), new LineRange(m[2], m[3])),
                        toLineRangeMappings(m[4])
                    )
            )
        };
        return diff;

        function toLineRangeMappings(changes: readonly ILineChange[]): readonly DetailedLineRangeMapping[] {
            return changes.map(
                (c) =>
                    new DetailedLineRangeMapping(
                        new LineRange(c[0], c[1]),
                        new LineRange(c[2], c[3]),
                        c[4]?.map(
                            (c) =>
                                new RangeMapping(new Range(c[0], c[1], c[2], c[3]), new Range(c[4], c[5], c[6], c[7]))
                        )
                    )
            );
        }
    }
}
