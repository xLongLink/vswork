/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IProcessEnvironment } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import {
    IProcessProperty,
    IProcessReadyEvent,
    IShellLaunchConfig,
    ITerminalBackend,
    ITerminalBackendRegistry,
    ITerminalProcessOptions,
    ProcessPropertyType,
    TerminalExtensions
} from '@vswork/platform/terminal/common/terminal.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@vswork/workbench/common/contributions.js';
import { ITerminalService } from '@vswork/workbench/contrib/terminal/browser/terminal.js';

/**
 * Registers an in-memory terminal backend so E2E scenarios that open a
 * terminal do not need a pty host. Loaded only by the desktop web test entry
 * point: the mobile bundle ships no terminal service.
 */
class MockTerminalBackendContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'sessions.test.mockTerminalBackend';

    constructor(@ITerminalService private readonly terminalService: ITerminalService) {
        super();
        this.registerMockTerminalBackend();
    }

    private registerMockTerminalBackend(): void {
        const backend = this.createMockTerminalBackend();
        Registry.as<ITerminalBackendRegistry>(TerminalExtensions.Backend).registerTerminalBackend(backend);
        this.terminalService.registerProcessSupport(true);
        console.log('[Sessions Web Test] Registered mock terminal backend');
    }

    private createMockTerminalBackend(): ITerminalBackend {
        return {
            remoteAuthority: undefined,
            isResponsive: true,
            whenReady: Promise.resolve(),
            setReady: () => {},
            onDidRequestDetach: Event.None,
            attachToProcess: () => {
                return Promise.reject(new Error('Not supported'));
            },
            attachToRevivedProcess: () => {
                return Promise.reject(new Error('Not supported'));
            },
            listProcesses: () => Promise.resolve([]),
            getProfiles: () => Promise.resolve([]),
            getDefaultSystemShell: () => Promise.resolve('/bin/mock-shell'),
            getShellEnvironment: () => Promise.resolve({}),
            setTerminalLayoutInfo: async () => {},
            getTerminalLayoutInfo: () => Promise.resolve(undefined),
            reduceConnectionGraceTime: async () => {},
            requestDetachInstance: () => Promise.resolve(undefined),
            acceptDetachInstanceReply: async () => {},
            persistTerminalState: async () => {},
            createProcess: (
                _shellLaunchConfig: IShellLaunchConfig,
                _cwd: string | URI,
                _cols: number,
                _rows: number,
                _unicodeVersion: string,
                _env: IProcessEnvironment,
                _options: ITerminalProcessOptions,
                _shouldPersist: boolean
            ) => {
                const onProcessData = new Emitter<string>();
                const onProcessReady = new Emitter<IProcessReadyEvent>();
                const onProcessExit = new Emitter<number | undefined>();
                const onDidChangeHasChildProcesses = new Emitter<boolean>();
                const onDidChangeProperty = new Emitter<IProcessProperty<ProcessPropertyType>>();

                // Resolve cwd from createProcess arg or shellLaunchConfig
                const rawCwd = _cwd || _shellLaunchConfig.cwd;
                const cwd = !rawCwd ? '/' : typeof rawCwd === 'string' ? rawCwd : rawCwd.path;
                console.log(
                    `[Sessions Web Test] Mock terminal createProcess cwd: '${cwd}' (raw _cwd: '${String(_cwd)}', slc.cwd: '${String(_shellLaunchConfig.cwd)}')`
                );

                // Fire ready after a microtask so the terminal service can wire up listeners
                setTimeout(() => {
                    onProcessReady.fire({ pid: 1, cwd, windowsPty: undefined });
                }, 0);

                return Promise.resolve({
                    id: 0,
                    shouldPersist: false,
                    onProcessData: onProcessData.event,
                    onProcessReady: onProcessReady.event,
                    onDidChangeHasChildProcesses: onDidChangeHasChildProcesses.event,
                    onDidChangeProperty: onDidChangeProperty.event,
                    onProcessExit: onProcessExit.event,
                    start: () => Promise.resolve(undefined),
                    shutdown: () => {},
                    input: () => {},
                    sendSignal: () => {},
                    resize: () => {},
                    clearBuffer: () => {},
                    acknowledgeDataEvent: () => {},
                    setUnicodeVersion: async () => {},
                    getInitialCwd: () => Promise.resolve(cwd),
                    getCwd: () => Promise.resolve(cwd),
                    getLatency: () => Promise.resolve([]),
                    processBinary: async () => {},
                    refreshProperty: (property: ProcessPropertyType) =>
                        asPromise(() => {
                            throw new Error(`Not supported: ${property}`);
                        }),
                    updateProperty: async () => {},
                    clearUnrespondedRequest: () => {}
                });
            },
            getWslPath: (original: string, _direction: 'unix-to-win' | 'win-to-unix') => Promise.resolve(original),
            getEnvironment: () => Promise.resolve({}),
            getLatency: () => Promise.resolve([]),
            getPerformanceMarks: () => Promise.resolve([]),
            updateTitle: async () => {},
            updateIcon: async () => {},
            setNextCommandId: async () => {},
            restartPtyHost: () => {},
            installAutoReply: async () => {},
            uninstallAllAutoReplies: async () => {},
            onPtyHostUnresponsive: Event.None,
            onPtyHostResponsive: Event.None,
            onPtyHostRestart: Event.None
        };
    }
}

registerWorkbenchContribution2(
    MockTerminalBackendContribution.ID,
    MockTerminalBackendContribution,
    WorkbenchPhase.BlockStartup
);
