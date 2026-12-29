/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { autorun, IObservable, IReader } from '@vswork/core/common/observable.js';

import { ToolConfirmKind } from '../constants.js';
import {
    IToolConfirmationMessages,
    IToolResult,
    ToolInvocationPresentation
} from '../tools/languageModelToolsService.js';
import type {
    ConfirmedReason,
    IChatMcpAuthenticationRequiredServer,
    IChatToolInvocation,
    IChatToolInvocationSerialized,
    ToolConfirmationSource
} from './chatService.js';

export const enum StateKind {
    /** Tool call is streaming partial input from the LM */
    Streaming,
    WaitingForConfirmation,
    Executing,
    WaitingForPostApproval,
    Completed,
    Cancelled,
    WaitingForAuthentication
}

interface IChatToolInvocationStateBase {
    type: StateKind;
}

export interface IChatToolInvocationStreamingState extends IChatToolInvocationStateBase {
    type: StateKind.Streaming;
    /** Observable partial input from the LM stream */
    readonly partialInput: IObservable<unknown>;
    /** Custom invocation message from handleToolStream */
    readonly streamingMessage: IObservable<string | IMarkdownString | undefined>;
}

/** Properties available after streaming is complete */
interface IChatToolInvocationPostStreamState {
    readonly parameters: unknown;
    readonly confirmationMessages?: IToolConfirmationMessages;
}

interface IChatToolInvocationWaitingForConfirmationState
    extends IChatToolInvocationStateBase, IChatToolInvocationPostStreamState {
    type: StateKind.WaitingForConfirmation;
    confirm(this: void, reason: ConfirmedReason): void;
}

interface IChatToolInvocationPostConfirmState extends IChatToolInvocationPostStreamState {
    confirmed: ConfirmedReason;
}

interface IChatToolInvocationExecutingState extends IChatToolInvocationStateBase, IChatToolInvocationPostConfirmState {
    type: StateKind.Executing;
    progress: IObservable<{ message?: string | IMarkdownString; progress: number | undefined }>;
}

export interface IChatToolInvocationWaitingForAuthenticationState
    extends IChatToolInvocationStateBase, IChatToolInvocationPostConfirmState {
    type: StateKind.WaitingForAuthentication;
    readonly server: IChatMcpAuthenticationRequiredServer;
    cancel(this: void): void;
}

interface IChatToolInvocationPostExecuteState extends IChatToolInvocationPostConfirmState {
    resultDetails: IToolResult['toolResultDetails'];
    resultError?: IToolResult['toolResultError'];
}

interface IChatToolWaitingForPostApprovalState
    extends IChatToolInvocationStateBase, IChatToolInvocationPostExecuteState {
    type: StateKind.WaitingForPostApproval;
    confirm(this: void, reason: ConfirmedReason): void;
    contentForModel: IToolResult['content'];
}

interface IChatToolInvocationCompleteState extends IChatToolInvocationStateBase, IChatToolInvocationPostExecuteState {
    type: StateKind.Completed;
    postConfirmed: ConfirmedReason | undefined;
    contentForModel: IToolResult['content'];
}

interface IChatToolInvocationCancelledState extends IChatToolInvocationStateBase, IChatToolInvocationPostStreamState {
    type: StateKind.Cancelled;
    reason: ToolConfirmKind.Denied | ToolConfirmKind.Skipped;
    source?: ToolConfirmationSource;
    /** Optional message explaining why the tool was cancelled (e.g., from hook denial) */
    reasonMessage?: string | IMarkdownString;
    resultDetails?: IToolResult['toolResultDetails'];
}

export type State =
    | IChatToolInvocationStreamingState
    | IChatToolInvocationWaitingForConfirmationState
    | IChatToolInvocationExecutingState
    | IChatToolInvocationWaitingForAuthenticationState
    | IChatToolWaitingForPostApprovalState
    | IChatToolInvocationCompleteState
    | IChatToolInvocationCancelledState;

export function executionConfirmedOrDenied(
    invocation: IChatToolInvocation | IChatToolInvocationSerialized,
    reader?: IReader
): ConfirmedReason | undefined {
    if (invocation.kind === 'toolInvocationSerialized') {
        if (invocation.isConfirmed === undefined || typeof invocation.isConfirmed === 'boolean') {
            return { type: invocation.isConfirmed ? ToolConfirmKind.UserAction : ToolConfirmKind.Denied };
        }
        return invocation.isConfirmed;
    }

    const state = invocation.state.read(reader);
    if (state.type === StateKind.Streaming || state.type === StateKind.WaitingForConfirmation) {
        return undefined; // don't know yet
    }
    if (state.type === StateKind.Cancelled) {
        return { type: state.reason, ...(state.source !== undefined ? { source: state.source } : {}) };
    }

    return state.confirmed;
}

export function awaitConfirmation(
    invocation: IChatToolInvocation,
    token?: CancellationToken
): Promise<ConfirmedReason> {
    const reason = executionConfirmedOrDenied(invocation);
    if (reason) {
        return Promise.resolve(reason);
    }

    const store = new DisposableStore();
    return new Promise<ConfirmedReason>((resolve) => {
        if (token) {
            store.add(
                token.onCancellationRequested(() => {
                    resolve({ type: ToolConfirmKind.Denied });
                })
            );
        }

        store.add(
            autorun((reader) => {
                const reason = executionConfirmedOrDenied(invocation, reader);
                if (reason) {
                    store.dispose();
                    resolve(reason);
                }
            })
        );
    }).finally(() => {
        store.dispose();
    });
}

function postApprovalConfirmedOrDenied(invocation: IChatToolInvocation, reader?: IReader): ConfirmedReason | undefined {
    const state = invocation.state.read(reader);
    if (state.type === StateKind.Completed) {
        return state.postConfirmed || { type: ToolConfirmKind.ConfirmationNotNeeded };
    }
    if (state.type === StateKind.Cancelled) {
        return { type: state.reason, ...(state.source !== undefined ? { source: state.source } : {}) };
    }

    return undefined;
}

export function confirmWith(invocation: IChatToolInvocation | undefined, reason: ConfirmedReason) {
    const state = invocation?.state.get();
    if (state?.type === StateKind.WaitingForConfirmation || state?.type === StateKind.WaitingForPostApproval) {
        state.confirm(reason);
        return true;
    }
    return false;
}

export function awaitPostConfirmation(
    invocation: IChatToolInvocation,
    token?: CancellationToken
): Promise<ConfirmedReason> {
    const reason = postApprovalConfirmedOrDenied(invocation);
    if (reason) {
        return Promise.resolve(reason);
    }

    const store = new DisposableStore();
    return new Promise<ConfirmedReason>((resolve) => {
        if (token) {
            store.add(
                token.onCancellationRequested(() => {
                    resolve({ type: ToolConfirmKind.Denied });
                })
            );
        }

        store.add(
            autorun((reader) => {
                const reason = postApprovalConfirmedOrDenied(invocation, reader);
                if (reason) {
                    store.dispose();
                    resolve(reason);
                }
            })
        );
    }).finally(() => {
        store.dispose();
    });
}

export function resultDetails(invocation: IChatToolInvocation | IChatToolInvocationSerialized, reader?: IReader) {
    if (invocation.kind === 'toolInvocationSerialized') {
        return invocation.resultDetails;
    }

    const state = invocation.state.read(reader);
    if (
        state.type === StateKind.Completed ||
        state.type === StateKind.WaitingForPostApproval ||
        state.type === StateKind.Cancelled
    ) {
        return state.resultDetails;
    }

    return undefined;
}

export function resultError(
    invocation: IChatToolInvocation | IChatToolInvocationSerialized,
    reader?: IReader
): IToolResult['toolResultError'] {
    if (invocation.kind === 'toolInvocationSerialized') {
        return invocation.resultError;
    }
    const state = invocation.state.read(reader);
    return state.type === StateKind.Completed || state.type === StateKind.WaitingForPostApproval
        ? state.resultError
        : undefined;
}

export function isComplete(invocation: IChatToolInvocation | IChatToolInvocationSerialized, reader?: IReader): boolean {
    if (invocation.kind === 'toolInvocationSerialized') {
        return true; // always cancelled or complete
    }

    const state = invocation.state.read(reader);
    return state.type === StateKind.Completed || state.type === StateKind.Cancelled;
}

export function isEffectivelyHidden(
    invocation: IChatToolInvocation | IChatToolInvocationSerialized,
    reader?: IReader
): boolean {
    if (invocation.presentation === ToolInvocationPresentation.Hidden) {
        return true;
    }
    if (invocation.presentation === ToolInvocationPresentation.HiddenAfterComplete && isComplete(invocation, reader)) {
        return true;
    }
    return false;
}

export function isImageGeneration(invocation: IChatToolInvocation | IChatToolInvocationSerialized): boolean {
    return (
        invocation.toolSpecificData?.kind === 'generatedImage' ||
        (invocation.toolSpecificData?.kind === 'input' && !!invocation.toolSpecificData.imageGeneration) ||
        invocation.toolId === 'image_gen.imagegen' ||
        invocation.toolId === 'image_generation'
    );
}

export function isStreaming(
    invocation: IChatToolInvocation | IChatToolInvocationSerialized,
    reader?: IReader
): boolean {
    if (invocation.kind === 'toolInvocationSerialized') {
        return false;
    }

    const state = invocation.state.read(reader);
    return state.type === StateKind.Streaming;
}

/**
 * Get parameters from invocation. Returns undefined during streaming state.
 */
export function getParameters(
    invocation: IChatToolInvocation | IChatToolInvocationSerialized,
    reader?: IReader
): unknown {
    if (invocation.kind === 'toolInvocationSerialized') {
        return undefined; // serialized invocations don't store parameters
    }

    const state = invocation.state.read(reader);
    if (state.type === StateKind.Streaming) {
        return undefined;
    }

    return state.parameters;
}

/**
 * Get confirmation messages from invocation. Returns undefined during streaming state.
 */
export function getConfirmationMessages(
    invocation: IChatToolInvocation | IChatToolInvocationSerialized,
    reader?: IReader
): IToolConfirmationMessages | undefined {
    if (invocation.kind === 'toolInvocationSerialized') {
        return undefined; // serialized invocations don't store confirmation messages
    }

    const state = invocation.state.read(reader);
    if (state.type === StateKind.Streaming) {
        return undefined;
    }

    return state.confirmationMessages;
}
