/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { Location } from '@vswork/editor/common/languages.js';

import { IToolResult } from '../../../../../chat/common/tools/languageModelToolsService.js';
import { ITaskSummary } from '../../../../../tasks/common/taskService.js';
import { OutputMonitorState } from '../monitoring/types.js';

export function taskInvocationUnavailable(): IToolResult {
    const message = localize('copilotChat.taskInvocationUnavailable', 'This task tool requires a live chat request.');
    return { content: [{ kind: 'text', value: message }], toolResultMessage: message, toolResultError: message };
}

export function toolResultDetailsFromResponse(
    terminalResults: { output: string; resources?: ILinkLocation[] }[]
): (URI | Location)[] {
    return Array.from(
        new Map(
            terminalResults.flatMap(
                (r) =>
                    r.resources
                        ?.filter((res) => res.uri)
                        .map((res) => {
                            const range = res.range;
                            const item = range !== undefined ? { uri: res.uri, range } : res.uri;
                            const key =
                                range !== undefined
                                    ? `${res.uri.toString()}-${range.toString()}`
                                    : `${res.uri.toString()}`;
                            return [key, item] as [string, URI | Location];
                        }) ?? []
            )
        ).values()
    );
}

export function toolResultMessageFromResponse(
    result: ITaskSummary | undefined,
    taskLabel: string,
    toolResultDetails: (URI | Location)[],
    terminalResults: { output: string; resources?: ILinkLocation[]; state: OutputMonitorState }[],
    getOutputTool?: boolean,
    isBackground?: boolean
): MarkdownString {
    let resultSummary = '';
    if (result?.exitCode) {
        resultSummary = localize(
            'copilotChat.taskFailedWithExitCode',
            'Task `{0}` failed with exit code {1}.',
            taskLabel,
            result.exitCode
        );
    } else {
        resultSummary += `\`${taskLabel}\` task `;
        const problemCount = toolResultDetails.length;
        if (getOutputTool) {
            return problemCount
                ? new MarkdownString(
                      `Got output for ${resultSummary} with \`${problemCount}\` problem${problemCount === 1 ? '' : 's'}`
                  )
                : new MarkdownString(`Got output for ${resultSummary}`);
        } else {
            const problemCount = toolResultDetails.length;
            resultSummary += terminalResults.every((r) => r.state === OutputMonitorState.Idle)
                ? problemCount
                    ? `finished with \`${problemCount}\` problem${problemCount === 1 ? '' : 's'}`
                    : 'finished'
                : isBackground
                  ? problemCount
                      ? `started and will continue to run in the background with \`${problemCount}\` problem${problemCount === 1 ? '' : 's'}`
                      : 'started and will continue to run in the background'
                  : problemCount
                    ? `started with \`${problemCount}\` problem${problemCount === 1 ? '' : 's'}`
                    : 'started';
        }
    }
    return new MarkdownString(resultSummary);
}

export interface ILinkLocation {
    uri: URI;
    range?: Range;
}
