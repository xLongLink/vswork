/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, timeout } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { testWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import {
    IWorkspaceContextService,
    UNKNOWN_EMPTY_WINDOW_WORKSPACE
} from '@vswork/platform/workspace/common/workspace.js';

import {
    restoreWalkthroughsConfigurationKey,
    StartupPageRunnerContribution
} from '../../../../src/contrib/welcomeGettingStarted/browser/startupPage.js';
import { IAgentsModeService } from '../../../../src/services/agentsMode/common/agentsMode.js';
import { IEditorService } from '../../../../src/services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '../../../../src/services/environment/common/environmentService.js';
import { IWorkbenchLayoutService } from '../../../../src/services/layout/browser/layoutService.js';
import { ILifecycleService, LifecyclePhase } from '../../../../src/services/lifecycle/common/lifecycle.js';
import { TestLifecycleService, TestStorageService } from '../../../common/workbenchTestServices.js';

suite('StartupPageRunnerContribution in Agents mode', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    async function opened(isAgentsMode: boolean): Promise<number> {
        let opens = 0;
        const storageService = store.add(new TestStorageService());
        // A walkthrough to restore in this window, which opens whatever the startup editor setting is
        storageService.store(
            restoreWalkthroughsConfigurationKey,
            JSON.stringify({ folder: UNKNOWN_EMPTY_WINDOW_WORKSPACE.id, category: 'c', step: 's' }),
            StorageScope.PROFILE,
            StorageTarget.MACHINE
        );
        const lifecycleService = store.add(new TestLifecycleService());
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(IConfigurationService, new TestConfigurationService());
        instantiationService.stub(IEditorService, {
            onDidCloseEditor: Event.None,
            openEditor: () =>
                asPromise(() => {
                    opens++;
                    return undefined;
                })
        });
        instantiationService.stub(IFileService, {});
        instantiationService.stub(IWorkspaceContextService, { getWorkspace: () => testWorkspace() });
        instantiationService.stub(ILifecycleService, lifecycleService);
        instantiationService.stub(IWorkbenchLayoutService, { hasFocus: () => false });
        instantiationService.stub(IProductService, {});
        instantiationService.stub(ICommandService, {});
        instantiationService.stub(IWorkbenchEnvironmentService, { skipWelcome: true });
        instantiationService.stub(IStorageService, storageService);
        instantiationService.stub(INotificationService, {});
        instantiationService.stub(IContextKeyService, new MockContextKeyService());
        instantiationService.stub(IAgentsModeService, { isSupported: true, isActive: isAgentsMode });

        store.add(instantiationService.createInstance(StartupPageRunnerContribution));
        lifecycleService.phase = LifecyclePhase.Restored;
        await timeout(0);
        return opens;
    }

    test('opens no startup editor in the mode, where it would outside it', async () => {
        assert.deepStrictEqual(
            { inMode: await opened(true), outsideMode: await opened(false) },
            { inMode: 0, outsideMode: 1 }
        );
    });
});
