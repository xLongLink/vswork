/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestExperimentTriggerTelemetryService } from '@vswork/platform/tests/telemetry/common/experimentTriggerTestUtils.js';

import { openLevelUpInsteadOfWalkthrough } from '../../../../../src/contrib/chat/browser/levelUp/levelUpWalkthrough.js';

suite('Level Up walkthrough', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function open(walkthroughId: string, options: { enabled: boolean; chatEnabled?: boolean }) {
        const telemetryService = new TestExperimentTriggerTelemetryService();
        const executed: unknown[][] = [];
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(ITelemetryService, telemetryService);
        instantiationService.stub(
            IConfigurationService,
            new TestConfigurationService({ chat: { levelUp: { enabled: options.enabled } } })
        );
        instantiationService.stub(
            IContextKeyService,
            new (class extends mock<IContextKeyService>() {
                override contextMatchesRules() {
                    return options.chatEnabled ?? true;
                }
            })()
        );
        instantiationService.stub(
            ICommandService,
            new (class extends mock<ICommandService>() {
                override executeCommand<R>(id: string, ...args: unknown[]): Promise<R> {
                    return asPromise(() => {
                        executed.push([id, ...args]);
                        return undefined as R;
                    });
                }
            })()
        );
        const opened = instantiationService.invokeFunction((accessor) =>
            openLevelUpInsteadOfWalkthrough(accessor, walkthroughId)
        );
        return { opened, triggers: telemetryService.triggers, executed };
    }

    test('opens Level Up instead of the Copilot walkthrough when enabled, after the experiment trigger in every arm', () => {
        const copilotWalkthrough = 'GitHub.copilot-chat#copilotWelcome';

        assert.deepStrictEqual(
            {
                treatment: open(copilotWalkthrough, { enabled: true }),
                control: open(copilotWalkthrough, { enabled: false }),
                chatDisabled: open(copilotWalkthrough, { enabled: true, chatEnabled: false }),
                otherWalkthrough: open('Setup', { enabled: true })
            },
            {
                treatment: {
                    opened: true,
                    triggers: ['config.chat.levelUp.enabled'],
                    executed: [['workbench.action.chat.openLevelUp', { source: 'copilotWalkthrough' }]]
                },
                control: { opened: false, triggers: ['config.chat.levelUp.enabled'], executed: [] },
                chatDisabled: { opened: false, triggers: ['config.chat.levelUp.enabled'], executed: [] },
                otherWalkthrough: { opened: false, triggers: [], executed: [] }
            }
        );
    });
});
