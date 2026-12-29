/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';

import { AICustomizationSources } from '../../../../../../src/contrib/chat/common/aiCustomizationWorkspaceService.js';
import {
    createVSCodeHarnessDescriptor,
    ICustomizationHarnessService,
    type IHarnessDescriptor
} from '../../../../../../src/contrib/chat/common/customizationHarnessService.js';
import { resolveAgentFileSkills } from '../../../../../../src/contrib/chat/common/promptSyntax/languageProviders/promptSkillResolver.js';
import { PromptsType, Target } from '../../../../../../src/contrib/chat/common/promptSyntax/promptTypes.js';

suite('PromptSkillResolver', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('treats harnesses without an item provider as resolved empty inventories', async () => {
        const localDescriptor = createVSCodeHarnessDescriptor();
        const skillDescriptor = {
            ...localDescriptor,
            id: 'copilot-with-skills',
            customAgentTarget: Target.GitHubCopilot,
            itemProvider: {
                onDidChange: Event.None,
                provideChatSessionCustomizations: () =>
                    asPromise(() => [
                        {
                            uri: URI.parse('test:/skills/review/SKILL.md'),
                            type: PromptsType.skill,
                            name: 'review',
                            source: AICustomizationSources.local,
                            extensionId: undefined,
                            pluginUri: undefined,
                            enabled: true
                        }
                    ])
            }
        };
        const providerlessDescriptor = {
            ...localDescriptor,
            id: 'copilot-without-provider',
            customAgentTarget: Target.GitHubCopilot,
            itemProvider: undefined
        };
        const harnessService = new (class extends mock<ICustomizationHarnessService>() {
            override readonly availableHarnesses = constObservable<readonly IHarnessDescriptor[]>([
                localDescriptor,
                skillDescriptor,
                providerlessDescriptor
            ]);
            override getActiveDescriptor() {
                return localDescriptor;
            }
            override getSessionResourceForHarness(harnessId: string) {
                return URI.parse(`test:/${harnessId}`);
            }
        })();

        const catalogue = await resolveAgentFileSkills(
            Target.GitHubCopilot,
            harnessService,
            new NullLogService(),
            CancellationToken.None
        );

        assert.deepStrictEqual(
            { isResolved: catalogue.isResolved, skills: catalogue.skills.map((skill) => skill.name) },
            { isResolved: true, skills: ['review'] }
        );
    });
});
