/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { autorun } from '@vswork/core/common/observable.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ConfigurationTarget } from '@vswork/platform/configuration/common/configuration.js';
import { Configuration, ConfigurationModel } from '@vswork/platform/configuration/common/configurationModels.js';
import {
    ConfigurationScope,
    Extensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { observableConfigValue } from '@vswork/platform/observable/common/platformObservableUtils.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { getCustomizationsPresentation } from '@vswork/workbench/contrib/sessions/browser/views/sessionsView.js';
import { SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING } from '@vswork/workbench/contrib/sessions/common/sessionConfig.js';

import { sessionsConfiguration } from '../../../../src/contrib/sessions/browser/sessions.contribution.js';

suite('Sessions sidebar separate navigation', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('registers a user setting backed by the existing experiment', () => {
        const registry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);
        const alreadyRegistered = registry.getConfigurations().includes(sessionsConfiguration);
        if (!alreadyRegistered) {
            registry.registerConfiguration(sessionsConfiguration);
        }
        disposables.add(
            toDisposable(() => {
                if (!alreadyRegistered) {
                    registry.deregisterConfigurations([sessionsConfiguration]);
                }
            })
        );
        const property = registry.getConfigurationProperties()[SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING];
        const defaultValue: unknown = property.default;
        assert.deepStrictEqual(
            {
                type: property.type,
                default: defaultValue,
                scope: property.scope,
                experiment: property.experiment,
                included: property.included
            },
            {
                type: 'boolean',
                default: false,
                scope: ConfigurationScope.WINDOW,
                experiment: { mode: 'auto', name: 'sessions.list.rearrage' },
                included: undefined
            }
        );
    });

    test('explicit user values override experiment defaults and resetting restores the default', () => {
        const logService = new NullLogService();
        const emptyModel = () => ConfigurationModel.createEmptyModel(logService);
        const defaults = emptyModel();
        defaults.setValue(SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING, true);
        const user = emptyModel();
        user.setValue(SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING, false);
        const configuration = new Configuration(
            defaults,
            emptyModel(),
            emptyModel(),
            user,
            emptyModel(),
            emptyModel(),
            new ResourceMap(),
            emptyModel(),
            new ResourceMap(),
            logService
        );
        const userDisabled = configuration.getValue(SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING, {}, undefined);

        const updatedDefaults = emptyModel();
        updatedDefaults.setValue(SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING, false);
        configuration.compareAndUpdateDefaultConfiguration(updatedDefaults);
        const updatedUser = emptyModel();
        updatedUser.setValue(SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING, true);
        configuration.compareAndUpdateLocalUserConfiguration(updatedUser);
        const userEnabled = configuration.getValue(SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING, {}, undefined);
        configuration.compareAndUpdateLocalUserConfiguration(emptyModel());

        assert.deepStrictEqual(
            {
                userDisabled,
                userEnabled,
                reset: configuration.getValue(SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING, {}, undefined)
            },
            { userDisabled: false, userEnabled: true, reset: false }
        );
    });

    test('updates the navigation presentation when the setting changes', async () => {
        const configurationService = new TestConfigurationService();
        disposables.add(configurationService.onDidChangeConfigurationEmitter);
        const separateNavigation = observableConfigValue(
            SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING,
            false,
            configurationService
        );
        const presentations: string[] = [];
        disposables.add(
            autorun((reader) => {
                presentations.push(getCustomizationsPresentation(false, true, false, separateNavigation.read(reader)));
            })
        );

        for (const value of [true, false]) {
            await configurationService.setUserConfiguration(SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING, value);
            configurationService.onDidChangeConfigurationEmitter.fire({
                source: ConfigurationTarget.USER,
                affectedKeys: new Set([SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING]),
                change: { keys: [SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING], overrides: [] },
                affectsConfiguration: (key) => key === SESSIONS_SIDEBAR_SEPARATE_NAVIGATION_SETTING
            });
        }

        assert.deepStrictEqual(presentations, ['control', 'treatment', 'control']);
    });
});
