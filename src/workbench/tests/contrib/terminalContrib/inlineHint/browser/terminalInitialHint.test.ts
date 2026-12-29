/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { strictEqual } from 'assert';

import { importAMDNodeModule } from '@vswork/core/amdX.js';
import { getActiveDocument } from '@vswork/core/browser/dom.js';
import { Emitter } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { ShellIntegrationAddon } from '@vswork/platform/terminal/common/xterm/shellIntegrationAddon.js';
import { TestXtermLogger } from '@vswork/platform/tests/terminal/common/terminalTestHelpers.js';
import type { Terminal } from '@xterm/xterm';

import { ChatAgentLocation, ChatModeKind } from '../../../../../src/contrib/chat/common/constants.js';
import { IChatAgent } from '../../../../../src/contrib/chat/common/participants/chatAgents.js';
import { InitialHintAddon } from '../../../../../src/contrib/terminalContrib/inlineHint/browser/terminal.initialHint.contribution.js';
import { workbenchInstantiationService } from '../../../../browser/workbenchTestServices.js';

suite('Terminal Initial Hint Addon', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    let eventCount = 0;
    let xterm: Terminal;
    let initialHintAddon: InitialHintAddon;
    const onDidChangeAgentsEmitter: Emitter<IChatAgent | undefined> = new Emitter();
    const onDidChangeAgents = onDidChangeAgentsEmitter.event;
    const agent: IChatAgent = {
        id: 'termminal',
        name: 'terminal',
        extensionId: new ExtensionIdentifier('test'),
        extensionVersion: undefined,
        extensionPublisherId: 'test',
        extensionDisplayName: 'test',
        metadata: {},
        slashCommands: [{ name: 'test', description: 'test' }],
        disambiguation: [],
        locations: [ChatAgentLocation.fromRaw('terminal')],
        modes: [ChatModeKind.Ask],
        invoke: () => {
            return Promise.resolve({});
        }
    };
    const editorAgent: IChatAgent = {
        id: 'editor',
        name: 'editor',
        extensionId: new ExtensionIdentifier('test-editor'),
        extensionVersion: undefined,
        extensionPublisherId: 'test-editor',
        extensionDisplayName: 'test-editor',
        metadata: {},
        slashCommands: [{ name: 'test', description: 'test' }],
        locations: [ChatAgentLocation.fromRaw('editor')],
        modes: [ChatModeKind.Ask],
        disambiguation: [],
        invoke: () => {
            return Promise.resolve({});
        }
    };
    setup(async () => {
        const instantiationService = workbenchInstantiationService({}, store);
        const TerminalCtor = (await importAMDNodeModule<typeof import('@xterm/xterm')>('@xterm/xterm', 'lib/xterm.js'))
            .Terminal;
        xterm = store.add(new TerminalCtor({ logger: TestXtermLogger }));
        const shellIntegrationAddon = store.add(
            new ShellIntegrationAddon('', true, undefined, undefined, new NullLogService())
        );
        initialHintAddon = store.add(
            instantiationService.createInstance(InitialHintAddon, shellIntegrationAddon.capabilities, onDidChangeAgents)
        );
        store.add(initialHintAddon.onDidRequestCreateHint(() => eventCount++));
        const testContainer = document.createElement('div');
        getActiveDocument().body.append(testContainer);
        store.add(toDisposable(() => testContainer.remove()));
        xterm.open(testContainer);

        xterm.loadAddon(shellIntegrationAddon);
        xterm.loadAddon(initialHintAddon);
    });

    suite('Chat providers', () => {
        test('hint is not shown when there are no chat providers', () => {
            eventCount = 0;
            xterm.focus();
            strictEqual(eventCount, 0);
        });
        test('hint is not shown when there is just an editor agent', () => {
            eventCount = 0;
            onDidChangeAgentsEmitter.fire(editorAgent);
            xterm.focus();
            strictEqual(eventCount, 0);
        });
        test('hint is shown when there is a terminal chat agent', () => {
            eventCount = 0;
            onDidChangeAgentsEmitter.fire(editorAgent);
            xterm.focus();
            strictEqual(eventCount, 0);
            onDidChangeAgentsEmitter.fire(agent);
            strictEqual(eventCount, 1);
        });
        test('hint is not shown again when another terminal chat agent is added if it has already shown', () => {
            eventCount = 0;
            onDidChangeAgentsEmitter.fire(agent);
            xterm.focus();
            strictEqual(eventCount, 1);
            onDidChangeAgentsEmitter.fire(agent);
            strictEqual(eventCount, 1);
        });
    });
});
