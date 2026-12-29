/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { getErrorMessage } from '@vswork/core/common/errors.js';
import { IJSONSchemaMap } from '@vswork/core/common/jsonSchema.js';
import { join, normalize } from '@vswork/core/common/path.js';
import * as platform from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { TestTextResourcePropertiesService } from '@vswork/editor/tests/common/services/testTextResourcePropertiesService.js';
import {
    ExtensionIdentifier,
    IExtensionDescription,
    TargetPlatform
} from '@vswork/platform/extensions/common/extensions.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';

import {
    IAdapterManager,
    IConfig,
    IDebugAdapterExecutable,
    IDebuggerContribution,
    IDebugSession
} from '../../../../src/contrib/debug/common/debug.js';
import { Debugger } from '../../../../src/contrib/debug/common/debugger.js';
import { ExecutableDebugAdapter } from '../../../../src/contrib/debug/node/debugAdapter.js';

suite('Debug - Debugger', () => {
    let _debugger: Debugger;

    const extensionFolderPath = '/a/b/c/';
    const debuggerContribution: IDebuggerContribution = {
        type: 'mock',
        label: 'Mock Debug',
        program: './out/mock/mockDebug.js',
        args: ['arg1', 'arg2'],
        configurationAttributes: {
            launch: {
                required: ['program'],
                properties: {
                    program: {
                        type: 'string',
                        description: 'Workspace relative path to a text file.',
                        default: 'readme.md'
                    }
                }
            }
        },
        variables: null!,
        initialConfigurations: [{ name: 'Mock-Debug', type: 'mock', request: 'launch', program: 'readme.md' }]
    };

    const extensionDescriptor0 = <IExtensionDescription>{
        id: 'adapter',
        identifier: new ExtensionIdentifier('adapter'),
        name: 'myAdapter',
        version: '1.0.0',
        publisher: 'vscode',
        extensionLocation: URI.file(extensionFolderPath),
        isBuiltin: false,
        isUserBuiltin: false,
        isUnderDevelopment: false,
        engines: null!,
        targetPlatform: TargetPlatform.UNDEFINED,
        contributes: { debuggers: [debuggerContribution] },
        enabledApiProposals: undefined,
        preRelease: false
    };

    const extensionDescriptor1 = {
        id: 'extension1',
        identifier: new ExtensionIdentifier('extension1'),
        name: 'extension1',
        version: '1.0.0',
        publisher: 'vscode',
        extensionLocation: URI.file('/e1/b/c/'),
        isBuiltin: false,
        isUserBuiltin: false,
        isUnderDevelopment: false,
        engines: null!,
        targetPlatform: TargetPlatform.UNDEFINED,
        contributes: {
            debuggers: [
                { type: 'mock', runtime: 'runtime', runtimeArgs: ['rarg'], program: 'mockprogram', args: ['parg'] }
            ]
        },
        enabledApiProposals: undefined,
        preRelease: false
    };

    const extensionDescriptor2 = {
        id: 'extension2',
        identifier: new ExtensionIdentifier('extension2'),
        name: 'extension2',
        version: '1.0.0',
        publisher: 'vscode',
        extensionLocation: URI.file('/e2/b/c/'),
        isBuiltin: false,
        isUserBuiltin: false,
        isUnderDevelopment: false,
        engines: null!,
        targetPlatform: TargetPlatform.UNDEFINED,
        contributes: {
            debuggers: [
                {
                    type: 'mock',
                    win: { runtime: 'winRuntime', program: 'winProgram' },
                    linux: { runtime: 'linuxRuntime', program: 'linuxProgram' },
                    osx: { runtime: 'osxRuntime', program: 'osxProgram' }
                }
            ]
        },
        enabledApiProposals: undefined,
        preRelease: false
    };

    const adapterManager = <IAdapterManager>{
        getDebugAdapterDescriptor(
            _session: IDebugSession,
            _config: IConfig
        ): Promise<IDebugAdapterExecutable | undefined> {
            return Promise.resolve(undefined);
        }
    };

    ensureNoDisposablesAreLeakedInTestSuite();

    const configurationService = new TestConfigurationService();
    const testResourcePropertiesService = new TestTextResourcePropertiesService(configurationService);

    setup(() => {
        _debugger = new Debugger(
            adapterManager,
            debuggerContribution,
            extensionDescriptor0,
            configurationService,
            testResourcePropertiesService,
            undefined!,
            undefined!,
            undefined!,
            undefined!,
            undefined!,
            undefined!
        );
    });

    teardown(() => {
        _debugger = null!;
    });

    test('attributes', () => {
        assert.strictEqual(_debugger.type, debuggerContribution.type);
        assert.strictEqual(_debugger.label, debuggerContribution.label);

        const ae = ExecutableDebugAdapter.platformAdapterExecutable([extensionDescriptor0], 'mock');

        assert.strictEqual(ae!.command, join(extensionFolderPath, debuggerContribution.program!));
        assert.deepStrictEqual(ae!.args, debuggerContribution.args);
    });

    test('merge platform specific attributes', function () {
        if (!process.versions.electron) {
            this.skip(); //TODO@debug this test fails when run in node.js environments
        }
        const ae = ExecutableDebugAdapter.platformAdapterExecutable(
            [extensionDescriptor1, extensionDescriptor2],
            'mock'
        )!;
        assert.strictEqual(
            ae.command,
            platform.isLinux ? 'linuxRuntime' : platform.isMacintosh ? 'osxRuntime' : 'winRuntime'
        );
        const xprogram = platform.isLinux ? 'linuxProgram' : platform.isMacintosh ? 'osxProgram' : 'winProgram';
        assert.deepStrictEqual(ae.args, ['rarg', normalize('/e2/b/c/') + xprogram, 'parg']);
    });

    test('initial config file content', () => {
        const expected = [
            '{',
            '	// Use IntelliSense to learn about possible attributes.',
            '	// Hover to view descriptions of existing attributes.',
            '	// For more information, visit: https://go.microsoft.com/fwlink/?linkid=830387',
            '	"version": "0.2.0",',
            '	"configurations": [',
            '		{',
            '			"name": "Mock-Debug",',
            '			"type": "mock",',
            '			"request": "launch",',
            '			"program": "readme.md"',
            '		}',
            '	]',
            '}'
        ].join(testResourcePropertiesService.getEOL(URI.file('somefile')));

        return _debugger.getInitialConfigurationContent().then(
            (content) => {
                assert.strictEqual(content, expected);
            },
            (err: unknown) => assert.fail(getErrorMessage(err))
        );
    });

    test('getSchemaAttributes logs malformed properties and ignores them', () => {
        let warningMessage: string | undefined;
        const logService = new (class extends NullLogService {
            override warn(message: string): void {
                warningMessage = message;
            }
        })();

        const malformedContribution: IDebuggerContribution = {
            ...debuggerContribution,
            configurationAttributes: {
                launch: { properties: { valid: { type: 'string' }, malformed: 'integer' as never } }
            }
        };
        const malformedDebugger = new Debugger(
            adapterManager,
            malformedContribution,
            extensionDescriptor0,
            configurationService,
            testResourcePropertiesService,
            undefined!,
            undefined!,
            undefined!,
            undefined!,
            undefined!,
            logService
        );
        const definitions: IJSONSchemaMap = { common: { properties: {} } };

        const attributes = malformedDebugger.getSchemaAttributes(definitions);

        assert.ok(attributes);
        assert.strictEqual(attributes[0].properties?.valid.type, 'string');
        assert.strictEqual(attributes[0].properties?.malformed, 'integer');
        assert.ok(warningMessage);
        assert.match(
            warningMessage,
            /^Ignoring malformed debug configuration schema properties for type 'mock': malformed$/
        );
    });
});
