/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { deepStrictEqual, strictEqual } from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { OperatingSystem } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import type { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import type { ICommandLineRewriterOptions } from '../../../../../src/contrib/terminalContrib/chatAgentTools/browser/tools/commandLineRewriter/commandLineRewriter.js';
import { CommandLineSandboxRewriter } from '../../../../../src/contrib/terminalContrib/chatAgentTools/browser/tools/commandLineRewriter/commandLineSandboxRewriter.js';
import type { TreeSitterCommandParser } from '../../../../../src/contrib/terminalContrib/chatAgentTools/browser/treeSitterCommandParser.js';
import {
    type ITerminalSandboxCommand,
    ITerminalSandboxService,
    TerminalSandboxPrerequisiteCheck
} from '../../../../../src/contrib/terminalContrib/chatAgentTools/common/terminalSandboxService.js';
import { workbenchInstantiationService } from '../../../../browser/workbenchTestServices.js';

suite('CommandLineSandboxRewriter', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    let instantiationService: TestInstantiationService;
    const stubTreeSitterCommandParser = (commands: ITerminalSandboxCommand[] = []): TreeSitterCommandParser =>
        ({ extractCommands: () => Promise.resolve(commands) }) as unknown as TreeSitterCommandParser;

    const stubSandboxService = (overrides: Partial<ITerminalSandboxService> = {}) => {
        instantiationService = workbenchInstantiationService({}, store);
        instantiationService.stub(ITerminalSandboxService, {
            _serviceBrand: undefined,
            isEnabled: () => Promise.resolve(false),
            isSandboxAllowNetworkEnabled: () => Promise.resolve(false),
            wrapCommand: (command, _requestUnsandboxedExecution) => {
                return Promise.resolve({ command, isSandboxWrapped: false });
            },
            getSandboxConfigPath: () => Promise.resolve('/tmp/sandbox.json'),
            checkForSandboxingPrereqs: () =>
                asPromise(() => ({
                    enabled: false,
                    sandboxConfigPath: undefined,
                    failedCheck: TerminalSandboxPrerequisiteCheck.Config
                })),
            getTempDir: () => undefined,
            setNeedsForceUpdateConfigFile: () => {},
            ...overrides
        });
    };

    function createRewriteOptions(command: string): ICommandLineRewriterOptions {
        return { commandLine: command, cwd: undefined, shell: 'bash', os: OperatingSystem.Linux };
    }

    test('returns undefined when sandbox is disabled', async () => {
        stubSandboxService();
        const rewriter = store.add(
            instantiationService.createInstance(CommandLineSandboxRewriter, stubTreeSitterCommandParser())
        );
        const result = await rewriter.rewrite(createRewriteOptions('echo hello'));
        strictEqual(result, undefined);
    });

    test('returns undefined when sandbox config is unavailable', async () => {
        stubSandboxService({
            wrapCommand: (command) => asPromise(() => ({ command: `wrapped:${command}`, isSandboxWrapped: true })),
            checkForSandboxingPrereqs: () =>
                asPromise(() => ({
                    enabled: false,
                    sandboxConfigPath: undefined,
                    failedCheck: TerminalSandboxPrerequisiteCheck.Config
                }))
        });

        const rewriter = store.add(
            instantiationService.createInstance(CommandLineSandboxRewriter, stubTreeSitterCommandParser())
        );
        const result = await rewriter.rewrite(createRewriteOptions('echo hello'));
        strictEqual(result, undefined);
    });

    test('returns undefined when sandbox dependencies are unavailable', async () => {
        stubSandboxService({
            checkForSandboxingPrereqs: () =>
                asPromise(() => ({
                    enabled: false,
                    sandboxConfigPath: '/tmp/sandbox.json',
                    failedCheck: TerminalSandboxPrerequisiteCheck.Dependencies,
                    missingDependencies: ['bubblewrap']
                }))
        });

        const rewriter = store.add(
            instantiationService.createInstance(CommandLineSandboxRewriter, stubTreeSitterCommandParser())
        );
        const result = await rewriter.rewrite(createRewriteOptions('echo hello'));
        strictEqual(result, undefined);
    });

    test('wraps command when sandbox is enabled and config exists', async () => {
        const calls: string[] = [];
        stubSandboxService({
            wrapCommand: (command, _requestUnsandboxedExecution, _shell, cwd, commandDetails) =>
                asPromise(() => {
                    calls.push(
                        `wrapCommand:${commandDetails?.map((command) => command.keyword).join(',') ?? ''}:${cwd?.path ?? ''}`
                    );
                    return { command: `wrapped:${command}`, isSandboxWrapped: true };
                }),
            checkForSandboxingPrereqs: () =>
                asPromise(() => {
                    calls.push('checkForSandboxingPrereqs');
                    return { enabled: true, sandboxConfigPath: '/tmp/sandbox.json', failedCheck: undefined };
                })
        });

        const rewriter = store.add(
            instantiationService.createInstance(
                CommandLineSandboxRewriter,
                stubTreeSitterCommandParser([{ keyword: 'node', args: [] }])
            )
        );
        const result = await rewriter.rewrite({ ...createRewriteOptions('echo hello'), cwd: URI.file('/workspace') });
        strictEqual(result?.rewritten, 'wrapped:echo hello');
        strictEqual(result?.reasoning, 'Wrapped command for sandbox execution');
        deepStrictEqual(calls, ['checkForSandboxingPrereqs', 'wrapCommand:node:/workspace']);
    });

    test('wraps command and forwards sandbox bypass flag when explicitly requested', async () => {
        const calls: string[] = [];
        stubSandboxService({
            wrapCommand: (command, requestUnsandboxedExecution, _shell, _cwd, commandDetails) =>
                asPromise(() => {
                    calls.push(`wrap:${command}:${String(requestUnsandboxedExecution)}`);
                    calls.push(`commands:${commandDetails?.map((command) => command.keyword).join(',') ?? ''}`);
                    return { command: `wrapped:${command}`, isSandboxWrapped: !requestUnsandboxedExecution };
                }),
            checkForSandboxingPrereqs: () =>
                asPromise(() => {
                    calls.push('prereqs');
                    return { enabled: true, sandboxConfigPath: '/tmp/sandbox.json', failedCheck: undefined };
                })
        });

        const rewriter = store.add(
            instantiationService.createInstance(
                CommandLineSandboxRewriter,
                stubTreeSitterCommandParser([{ keyword: 'git', args: [] }])
            )
        );
        const result = await rewriter.rewrite({
            ...createRewriteOptions('echo hello'),
            requestUnsandboxedExecution: true
        });

        strictEqual(result?.rewritten, 'wrapped:echo hello');
        strictEqual(result?.reasoning, 'Wrapped command for sandbox execution');
        deepStrictEqual(calls, ['prereqs', 'wrap:echo hello:true', 'commands:']);
    });

    test('forwards explicit sandboxed allow-network requests', async () => {
        const calls: string[] = [];
        stubSandboxService({
            wrapCommand: (command, _requestUnsandboxedExecution, _shell, _cwd, _commandDetails, requestAllowNetwork) =>
                asPromise(() => {
                    calls.push(`wrap:${command}:${String(requestAllowNetwork)}`);
                    return {
                        command: `network-sandbox:${command}`,
                        isSandboxWrapped: true,
                        requiresAllowNetworkConfirmation: true
                    };
                }),
            checkForSandboxingPrereqs: () =>
                Promise.resolve({ enabled: true, sandboxConfigPath: '/tmp/sandbox.json', failedCheck: undefined })
        });

        const rewriter = store.add(
            instantiationService.createInstance(CommandLineSandboxRewriter, stubTreeSitterCommandParser())
        );
        const result = await rewriter.rewrite({
            ...createRewriteOptions('curl https://example.com'),
            requestAllowNetwork: true
        });

        strictEqual(result?.rewritten, 'network-sandbox:curl https://example.com');
        strictEqual(result?.requiresAllowNetworkConfirmation, true);
        deepStrictEqual(calls, ['wrap:curl https://example.com:true']);
    });
});
