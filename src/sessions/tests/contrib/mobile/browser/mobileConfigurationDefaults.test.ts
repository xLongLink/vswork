/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { Configuration, ConfigurationModel } from '@vswork/platform/configuration/common/configurationModels.js';
import { Extensions, IConfigurationRegistry } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { DefaultConfiguration } from '@vswork/platform/configuration/common/configurations.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { NEW_SESSION_WELCOME_PHRASES_SETTING } from '@vswork/workbench/contrib/sessions/common/chatConstants.js';
import {
    ITreatmentWithAssignment,
    IWorkbenchAssignmentService
} from '@vswork/workbench/services/assignment/common/assignmentService.js';
import {
    ConfigurationDefaultOverridesContribution,
    WorkspaceService
} from '@vswork/workbench/services/configuration/browser/configurationService.js';
import { ExperimentalSettingsService } from '@vswork/workbench/services/configuration/common/experimentalSettings.js';
import { IWorkbenchEnvironmentService } from '@vswork/workbench/services/environment/common/environmentService.js';
import { IExtensionService } from '@vswork/workbench/services/extensions/common/extensions.js';

import { mobileConfigurationDefaults } from '../../../../src/contrib/mobile/browser/mobileConfigurationDefaults.js';
import '../../../../src/contrib/chat/browser/chat.contribution.js';

suite('Mobile configuration defaults', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const keys = [NEW_SESSION_WELCOME_PHRASES_SETTING];
    const registry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);

    test('entry-owned composer defaults reject experiment reassignment but still allow explicit user choices', async () => {
        const logService = new NullLogService();
        const before = keys.map((key): unknown => registry.getConfigurationProperties()[key].default);
        registry.registerDefaultConfigurations([mobileConfigurationDefaults]);
        let contribution: ConfigurationDefaultOverridesContribution | undefined;
        try {
            const requested: string[] = [];
            const processed = new DeferredPromise<void>();
            const assignments = store.add(new ExperimentalSettingsService());
            contribution = store.add(
                new ConfigurationDefaultOverridesContribution(
                    upcastPartial<IWorkbenchAssignmentService>({
                        onDidRefetchAssignments: Event.None,
                        getTreatmentWithAssignment: <T extends string | number | boolean>(
                            name: string
                        ): Promise<ITreatmentWithAssignment<T>> =>
                            asPromise(() => {
                                requested.push(name);
                                const assigned = keys.some((key) => name === `config.${key}`);
                                return {
                                    value: assigned ? (true as T) : undefined,
                                    hasAssignment: Promise.resolve(assigned)
                                };
                            })
                    }),
                    upcastPartial<IExtensionService>({
                        whenInstalledExtensionsRegistered: () => Promise.resolve(true)
                    }),
                    upcastPartial<WorkspaceService>({
                        reloadConfiguration: async () => {
                            await processed.complete();
                        }
                    }),
                    upcastPartial<IWorkbenchEnvironmentService>({ isSessionsWindow: true }),
                    logService,
                    assignments
                )
            );
            await processed.p;
            const defaults = await store.add(new DefaultConfiguration(logService)).initialize();
            const empty = ConfigurationModel.createEmptyModel(logService);
            const user = ConfigurationModel.createEmptyModel(logService);
            for (const key of keys) {
                user.setValue(key, true);
            }
            const configuration = new Configuration(
                defaults,
                empty,
                empty,
                user,
                empty,
                empty,
                new ResourceMap(),
                empty,
                new ResourceMap(),
                logService
            );
            assert.deepStrictEqual(
                {
                    mobileDefaults: keys.map((key) => defaults.getValue(key)),
                    experimentRequests: requested.filter((name) => keys.some((key) => name === `config.${key}`)),
                    assigned: keys.map((key) => assignments.hasAssignment(key)),
                    explicitValues: keys.map((key) => configuration.getValue(key, {}, undefined)),
                    cacheDefaults: mobileConfigurationDefaults.donotCache
                },
                {
                    mobileDefaults: [false],
                    experimentRequests: [],
                    assigned: [false],
                    explicitValues: [true],
                    cacheDefaults: true
                }
            );
        } finally {
            contribution?.dispose();
            registry.deregisterDefaultConfigurations([mobileConfigurationDefaults]);
        }
        assert.deepStrictEqual(
            keys.map((key): unknown => registry.getConfigurationProperties()[key].default),
            before
        );
    });
});
