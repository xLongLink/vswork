/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MaybePromise } from '@vswork/core/common/async.js';
import type { IDisposable } from '@vswork/core/common/lifecycle.js';
import type { OperatingSystem } from '@vswork/core/common/platform.js';
import type { URI } from '@vswork/core/common/uri.js';

import type { ITerminalSandboxPrecheckInputs } from '../../../common/terminalSandboxService.js';

export interface ICommandLineRewriter extends IDisposable {
    rewrite(options: ICommandLineRewriterOptions): MaybePromise<ICommandLineRewriterResult | undefined>;
}

export interface ICommandLineRewriterOptions {
    commandLine: string;
    cwd: URI | undefined;
    shell: string;
    os: OperatingSystem;
    isBackground?: boolean;
    requestUnsandboxedExecution?: boolean;
    sandboxPrecheckInputs?: ITerminalSandboxPrecheckInputs;
    requestAllowNetwork?: boolean;
}

export interface ICommandLineRewriterResult {
    rewritten: string;
    reasoning: string;
    //for scenarios where we want to show a different command in the chat UI than what is actually run in the terminal
    forDisplay?: string;
    isSandboxWrapped?: boolean;
    requiresUnsandboxConfirmation?: boolean;
    requiresAllowNetworkConfirmation?: boolean;
    blockedDomains?: string[];
    deniedDomains?: string[];
}
