/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { OperatingSystem, OS } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';

import { createDecorator } from '../../instantiation/common/instantiation.js';
import { TerminalCapability } from '../../terminal/common/capabilities/capabilities.js';

export const ITerminalSandboxService = createDecorator<ITerminalSandboxService>('terminalSandboxService');

export function getSandboxTempDir(userHome: URI, dataFolderName: string, windowId?: number): URI {
    const sandboxRoot = URI.joinPath(userHome, dataFolderName, 'tmp');
    return typeof windowId === 'number' ? URI.joinPath(sandboxRoot, `tmp_vscode_${windowId}`) : sandboxRoot;
}

export interface ITerminalSandboxResolvedNetworkDomains {
    allowedDomains: string[];
    deniedDomains: string[];
}

export const enum TerminalSandboxPrerequisiteCheck {
    Config = 'config',
    Dependencies = 'dependencies',
    Bubblewrap = 'bubblewrap'
}

export const enum TerminalSandboxPreCheckRemediation {
    DisableUnprivilagedusernamespaceRestriction = 'disableUserNamespaceRestriction'
}

export interface ITerminalSandboxPrerequisiteCheckResult {
    enabled: boolean;
    sandboxConfigPath: string | undefined;
    failedCheck: TerminalSandboxPrerequisiteCheck | undefined;
    missingDependencies?: string[];
    canInstallMissingDependencies?: boolean;
    remediations?: readonly TerminalSandboxPreCheckRemediation[];
    detail?: string;
}

export interface ITerminalSandboxWrapResult {
    command: string;
    isSandboxWrapped: boolean;
    blockedDomains?: string[];
    deniedDomains?: string[];
    requiresUnsandboxConfirmation?: boolean;
    requiresAllowNetworkConfirmation?: boolean;
}

export type TerminalSandboxFileAccessPermission = 'read' | 'write';

export interface ITerminalSandboxFileAccessCheckResult {
    allowed: boolean;
    denied: string[];
}

export interface ITerminalSandboxPrecheckInputs {
    /**
     * Whether the current caller is using the default approval permission flow.
     */
    readonly isDefaultApprovalPermissionEnabled?: boolean;
}

export interface ITerminalSandboxCommand {
    /**
     * Normalized command name without path or executable suffix.
     * For example, `/usr/bin/git` and `git.exe` both normalize to `git`.
     */
    keyword: string;
    /**
     * Command arguments after the executable token. These are used for
     * argument-sensitive sandbox allow-list rules, such as matching a specific
     * subcommand while ignoring global options.
     */
    args: readonly string[];
}

/**
 * Abstraction over terminal operations needed by the install flow.
 * Provided by the browser-layer caller so the common-layer service
 * does not import browser types directly.
 */
export interface ISandboxDependencyInstallTerminal {
    sendText(text: string, addNewLine?: boolean): Promise<void>;
    focus(): void;
    capabilities: {
        get(
            id: TerminalCapability.CommandDetection
        ): { onCommandFinished: Event<{ exitCode: number | undefined }> } | undefined;
        onDidAddCapability: Event<{ id: TerminalCapability }>;
    };
    onDidInputData: Event<string>;
    onDisposed: Event<unknown>;
}

export interface ISandboxDependencyInstallOptions {
    /**
     * Creates or obtains a terminal for running the install command.
     */
    createTerminal(): Promise<ISandboxDependencyInstallTerminal>;
    /**
     * Focuses the terminal for password entry.
     */
    focusTerminal(terminal: ISandboxDependencyInstallTerminal): Promise<void>;
    /**
     * The command-finished events of a terminal whose shell integration is not on the terminal itself, such as an
     * agent host terminal, whose host reports when a command finishes. Called once, with the exit code of the
     * command that starts in the terminal after subscribing.
     */
    onDidFinishCommand?(terminal: ISandboxDependencyInstallTerminal): Event<number | undefined> | undefined;
}

export interface ISandboxDependencyInstallResult {
    exitCode: number | undefined;
}

export interface ITerminalSandboxService {
    readonly _serviceBrand: undefined;
    isEnabled(precheckInputs?: ITerminalSandboxPrecheckInputs): Promise<boolean>;
    isSandboxAllowNetworkEnabled(precheckInputs?: ITerminalSandboxPrecheckInputs): Promise<boolean>;
    getOS(): Promise<OperatingSystem>;
    checkForSandboxingPrereqs(
        forceRefresh?: boolean,
        precheckInputs?: ITerminalSandboxPrecheckInputs
    ): Promise<ITerminalSandboxPrerequisiteCheckResult>;
    /**
     * Wraps a command line for sandbox execution. Command details are optional,
     * but when provided they are used to derive command-specific read/write
     * allow-list entries. When explicitly requested, `requestAllowNetwork`
     * retains sandbox execution while using a network-unrestricted config.
     */
    wrapCommand(
        command: string,
        requestUnsandboxedExecution?: boolean,
        shell?: string,
        cwd?: URI,
        commandDetails?: readonly ITerminalSandboxCommand[],
        requestAllowNetwork?: boolean
    ): Promise<ITerminalSandboxWrapResult>;
    checkFileAccess(
        permission: TerminalSandboxFileAccessPermission,
        paths: readonly string[],
        precheckInputs?: ITerminalSandboxPrecheckInputs
    ): Promise<ITerminalSandboxFileAccessCheckResult>;
    getSandboxConfigPath(
        forceRefresh?: boolean,
        precheckInputs?: ITerminalSandboxPrecheckInputs
    ): Promise<string | undefined>;
    getTempDir(): URI | undefined;
    setNeedsForceUpdateConfigFile(): void;
    /** Returns canonical allow/deny patterns, or a deny-all policy if a configured pattern cannot be normalized. */
    getResolvedNetworkDomains(): ITerminalSandboxResolvedNetworkDomains;
    getMissingSandboxDependencies(): Promise<string[]>;
    installMissingSandboxDependencies(
        missingDependencies: string[],
        sessionResource: URI | undefined,
        token: CancellationToken,
        options: ISandboxDependencyInstallOptions
    ): Promise<ISandboxDependencyInstallResult>;
    runSandboxRemediation(
        remediation: TerminalSandboxPreCheckRemediation,
        sessionResource: URI | undefined,
        token: CancellationToken,
        options: ISandboxDependencyInstallOptions
    ): Promise<ISandboxDependencyInstallResult>;
    /**
     * Runs a fixed sandbox repair command in a terminal the user can see, so `sudo`
     * can ask for a password there, and resolves with its exit code. Each argument
     * is quoted for the shell. Only pass commands built by trusted code, such as the
     * Copilot runtime's install plan.
     */
    runSandboxCommand(
        argv: readonly string[],
        sessionResource: URI | undefined,
        token: CancellationToken,
        options: ISandboxDependencyInstallOptions
    ): Promise<ISandboxDependencyInstallResult>;
}

export class NullTerminalSandboxService implements ITerminalSandboxService {
    readonly _serviceBrand: undefined;

    isEnabled(): Promise<boolean> {
        return Promise.resolve(false);
    }

    isSandboxAllowNetworkEnabled(): Promise<boolean> {
        return Promise.resolve(false);
    }

    getOS(): Promise<OperatingSystem> {
        return asPromise(() => {
            return OS;
        });
    }

    checkForSandboxingPrereqs(): Promise<ITerminalSandboxPrerequisiteCheckResult> {
        return Promise.resolve({ enabled: false, sandboxConfigPath: undefined, failedCheck: undefined });
    }

    wrapCommand(command: string): Promise<ITerminalSandboxWrapResult> {
        return asPromise(() => {
            return { command, isSandboxWrapped: false };
        });
    }

    checkFileAccess(): Promise<ITerminalSandboxFileAccessCheckResult> {
        return Promise.resolve({ allowed: true, denied: [] });
    }

    getSandboxConfigPath(): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }

    getTempDir(): URI | undefined {
        return undefined;
    }

    setNeedsForceUpdateConfigFile(): void {
        // No-op.
    }

    getResolvedNetworkDomains(): ITerminalSandboxResolvedNetworkDomains {
        return { allowedDomains: [], deniedDomains: [] };
    }

    getMissingSandboxDependencies(): Promise<string[]> {
        return Promise.resolve([]);
    }

    installMissingSandboxDependencies(): Promise<ISandboxDependencyInstallResult> {
        return Promise.resolve({ exitCode: undefined });
    }

    runSandboxRemediation(): Promise<ISandboxDependencyInstallResult> {
        return Promise.resolve({ exitCode: undefined });
    }

    runSandboxCommand(): Promise<ISandboxDependencyInstallResult> {
        return Promise.resolve({ exitCode: undefined });
    }
}
