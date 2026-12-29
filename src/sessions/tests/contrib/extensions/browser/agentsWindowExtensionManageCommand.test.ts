/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { EXTENSIONS_AGENTS_WINDOW_MANAGEMENT } from '@vswork/platform/extensions/common/extensions.js';
import {
    INotification,
    INotificationHandle,
    INotificationService
} from '@vswork/platform/notification/common/notification.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { IVisibleEditorPane } from '@vswork/workbench/common/editor.js';
import { AICustomizationManagementCommands } from '@vswork/workbench/contrib/chat/browser/aiCustomization/aiCustomizationManagement.js';
import { AICustomizationManagementEditor } from '@vswork/workbench/contrib/chat/browser/aiCustomization/aiCustomizationManagementEditor.js';
import { AICustomizationManagementSection } from '@vswork/workbench/contrib/chat/common/aiCustomizationWorkspaceService.js';
import { IEditorService } from '@vswork/workbench/services/editor/common/editorService.js';

import { manageExtension } from '../../../../src/contrib/extensions/browser/agentsWindowExtensionManageCommand.js';

suite('AgentsWindowExtensionManageCommand', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    async function runManageExtension(
        management: boolean,
        options?: { showsExtensions: boolean }
    ): Promise<{ commands: unknown[][]; notifications: string[]; shownExtensions: string[] }> {
        const commands: unknown[][] = [];
        const notifications: string[] = [];
        const shownExtensions: string[] = [];
        const activeEditorPane = options
            ? upcastPartial<IVisibleEditorPane>(
                  Object.assign(
                      Object.create(AICustomizationManagementEditor.prototype) as AICustomizationManagementEditor,
                      {
                          getActiveSectionWidget: () =>
                              options.showsExtensions
                                  ? {
                                        showExtension: (extensionId: string) => {
                                            shownExtensions.push(extensionId);
                                        }
                                    }
                                  : {}
                      }
                  )
              )
            : undefined;
        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.stub(
            IConfigurationService,
            new TestConfigurationService({ [EXTENSIONS_AGENTS_WINDOW_MANAGEMENT]: management })
        );
        instantiationService.stub(
            ICommandService,
            upcastPartial<ICommandService>({
                executeCommand: (id: string, ...args: unknown[]) =>
                    asPromise(() => {
                        commands.push([id, ...args]);
                        return undefined;
                    })
            })
        );
        instantiationService.stub(IEditorService, upcastPartial<IEditorService>({ activeEditorPane }));
        instantiationService.stub(
            INotificationService,
            new (class extends TestNotificationService {
                override notify(notification: INotification): INotificationHandle {
                    notifications.push(String(notification.message));
                    return super.notify(notification);
                }
            })()
        );

        await instantiationService.invokeFunction((accessor) => manageExtension(accessor, 'pub.ext'));
        return { commands, notifications, shownExtensions };
    }

    test(`says that it can't manage the extension when the Agents window doesn't manage extensions`, async () => {
        assert.deepStrictEqual(await runManageExtension(false), {
            commands: [],
            notifications: [`Extension 'pub.ext' can't be managed in this window right now.`],
            shownExtensions: []
        });
    });

    test(`shows the extension's page in the Extensions section of Agent Customizations`, async () => {
        assert.deepStrictEqual(await runManageExtension(true, { showsExtensions: true }), {
            commands: [[AICustomizationManagementCommands.OpenEditor, AICustomizationManagementSection.Extensions]],
            notifications: [],
            shownExtensions: ['pub.ext']
        });
    });

    test(`opens the Extensions section of Agent Customizations, and says when it can't show the extension there`, async () => {
        assert.deepStrictEqual(await runManageExtension(true, { showsExtensions: false }), {
            commands: [[AICustomizationManagementCommands.OpenEditor, AICustomizationManagementSection.Extensions]],
            notifications: [`Extension 'pub.ext' can't be managed in this window right now.`],
            shownExtensions: []
        });
    });
});
