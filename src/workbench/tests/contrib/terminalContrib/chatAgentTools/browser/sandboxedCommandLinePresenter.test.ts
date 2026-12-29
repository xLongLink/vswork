/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ok, strictEqual } from 'assert';

import { OperatingSystem } from '@vswork/core/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import type { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { SandboxedCommandLinePresenter } from '../../../../../src/contrib/terminalContrib/chatAgentTools/browser/tools/commandLinePresenter/sandboxedCommandLinePresenter.js';
import { ITerminalSandboxService } from '../../../../../src/contrib/terminalContrib/chatAgentTools/common/terminalSandboxService.js';
import { workbenchInstantiationService } from '../../../../browser/workbenchTestServices.js';

suite('SandboxedCommandLinePresenter', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    let instantiationService: TestInstantiationService;

    const createPresenter = (enabled: boolean = true) => {
        instantiationService = workbenchInstantiationService({}, store);
        instantiationService.stub(ITerminalSandboxService, {
            _serviceBrand: undefined,
            isEnabled: () => Promise.resolve(enabled),
            isSandboxAllowNetworkEnabled: () => Promise.resolve(false),
            wrapCommand: (command) => Promise.resolve({ command, isSandboxWrapped: false }),
            getSandboxConfigPath: () => Promise.resolve('/tmp/sandbox.json'),
            getTempDir: () => undefined,
            setNeedsForceUpdateConfigFile: () => {}
        });
        return instantiationService.createInstance(SandboxedCommandLinePresenter);
    };

    test('should return command line when sandboxing is enabled', async () => {
        const presenter = createPresenter();
        const commandLine =
            'ELECTRON_RUN_AS_NODE=1 "/path/to/electron" "/path/to/srt/cli.js" TMPDIR=/tmp --settings "/tmp/sandbox.json" -c "echo hello"';
        const result = await presenter.present({
            commandLine: { forDisplay: commandLine },
            shell: 'bash',
            os: OperatingSystem.Linux
        });
        ok(result);
        strictEqual(result.commandLine, commandLine);
        strictEqual(result.language, undefined);
        strictEqual(result.languageDisplayName, undefined);
    });

    test('should return command line for non-sandboxed command when enabled', async () => {
        const presenter = createPresenter();
        const commandLine = 'echo hello';
        const result = await presenter.present({
            commandLine: { forDisplay: commandLine },
            shell: 'bash',
            os: OperatingSystem.Linux
        });
        ok(result);
        strictEqual(result.commandLine, commandLine);
        strictEqual(result.language, undefined);
        strictEqual(result.languageDisplayName, undefined);
    });

    test('should use forDisplay over original when both are provided', async () => {
        const presenter = createPresenter();
        const result = await presenter.present({
            commandLine: { original: 'cd /some/path && ls -lh', forDisplay: 'ls -lh' },
            shell: 'bash',
            os: OperatingSystem.Linux
        });
        ok(result);
        strictEqual(result.commandLine, 'ls -lh');
    });

    test('should return undefined when sandboxing is disabled', async () => {
        const presenter = createPresenter(false);
        const result = await presenter.present({
            commandLine: {
                forDisplay:
                    'ELECTRON_RUN_AS_NODE=1 "/path/to/electron" "/path/to/srt/cli.js" TMPDIR=/tmp --settings "/tmp/sandbox.json" -c "echo hello"'
            },
            shell: 'bash',
            os: OperatingSystem.Linux
        });
        strictEqual(result, undefined);
    });
});
