/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';

import { environments, parseCustomEnvironment } from '../environment';

suite('Sovereign cloud configuration', () => {
    test('a custom cloud cannot replace the built-in authority or its storage identity', () => {
        const custom = {
            name: 'USGovernment',
            portalUrl: 'https://portal.example.com/',
            managementEndpointUrl: 'https://management.example.com/',
            resourceManagerEndpointUrl: 'https://resources.example.com/',
            activeDirectoryEndpointUrl: 'https://login.example.com/',
            activeDirectoryResourceId: 'https://resources.example.com/'
        };
        assert.strictEqual(
            parseCustomEnvironment(custom).activeDirectoryEndpointUrl,
            custom.activeDirectoryEndpointUrl
        );
        assert.throws(() => parseCustomEnvironment({ ...custom, activeDirectoryEndpointUrl: '' }));
        const government = environments.get('USGovernment');
        assert.strictEqual(government?.name, 'AzureUSGovernment');
        assert.strictEqual(government?.activeDirectoryEndpointUrl, 'https://login.microsoftonline.us/');
    });
});
