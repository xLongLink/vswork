/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';

import { EditorInputCapabilities } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { ISurveyDefinition } from './surveyQuestions.js';

const surveyIcon = registerIcon('survey', Codicon.feedback, localize('surveyIcon', 'Icon for the survey editor.'));

export class SurveyEditorInput extends EditorInput {
    static readonly ID = 'workbench.input.survey';

    private _source: string | undefined;

    constructor(
        readonly survey: ISurveyDefinition,
        /** The feature or attribution category associated with this survey (e.g. 'completions', 'agents', 'churn'). */
        source?: string
    ) {
        super();
        this._source = source;
    }

    get source(): string | undefined {
        return this._source;
    }

    /** Update the source when re-triggered while already open. */
    updateSource(source: string | undefined): void {
        this._source = source;
    }

    override get typeId(): string {
        return SurveyEditorInput.ID;
    }

    override get editorId(): string | undefined {
        return this.typeId;
    }

    override get resource(): URI | undefined {
        return URI.from({ scheme: 'vscode-survey', path: `/${this.survey.id}` });
    }

    override getName(): string {
        return this.survey.title;
    }

    override getIcon(): ThemeIcon | undefined {
        return surveyIcon;
    }

    override matches(other: unknown): boolean {
        return other instanceof SurveyEditorInput && other.survey.id === this.survey.id;
    }

    override get capabilities(): EditorInputCapabilities {
        return EditorInputCapabilities.Singleton | EditorInputCapabilities.Readonly;
    }
}
