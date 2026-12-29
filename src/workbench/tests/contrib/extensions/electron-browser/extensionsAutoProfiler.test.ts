/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { ExtensionsAutoProfiler } from '../../../../src/contrib/extensions/electron-browser/extensionsAutoProfiler.js';
import { IExtensionHostProfileService } from '../../../../src/contrib/extensions/electron-browser/runtimeExtensionsEditor.js';
import { INativeWorkbenchEnvironmentService } from '../../../../src/services/environment/electron-browser/environmentService.js';
import { IExtensionService } from '../../../../src/services/extensions/common/extensions.js';
import { ITimerService } from '../../../../src/services/timer/browser/timerService.js';

suite('ExtensionsAutoProfiler', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('does not register for extension test hosts', async () => {
        let didRegisterListener = false;
        const extensionService: Pick<IExtensionService, 'onDidChangeResponsiveChange'> = {
            onDidChangeResponsiveChange: () => {
                didRegisterListener = true;
                return { dispose() {} };
            }
        };
        const environmentService = {
            extensionTestsLocationURI: URI.file('/test')
        } as INativeWorkbenchEnvironmentService;
        const timerService = { perfBaseline: Promise.resolve(1) } as ITimerService;

        disposables.add(
            new ExtensionsAutoProfiler(
                extensionService as IExtensionService,
                undefined! as IExtensionHostProfileService,
                undefined!,
                undefined!,
                undefined!,
                undefined!,
                undefined!,
                environmentService,
                undefined!,
                undefined!,
                undefined!,
                timerService
            )
        );

        await Promise.resolve();
        assert.strictEqual(didRegisterListener, false);
    });
});
