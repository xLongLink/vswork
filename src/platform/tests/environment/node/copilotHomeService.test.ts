/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { join, resolve } from '@vswork/core/common/path.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { INativeEnvironmentService } from '../../../src/environment/common/environment.js';
import { CopilotHomeService } from '../../../src/environment/node/copilotHomeService.js';
import { TestInstantiationService } from '../../instantiation/common/instantiationServiceMock.js';

suite('CopilotHomeService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const override of [undefined, '', '/configured/copilot', 'relative-copilot']) {
        test(`resolves and retains the ${override ? 'configured ' + override : 'default'} home`, () => {
            const previous = process.env.COPILOT_HOME;
            store.add(
                toDisposable(() => {
                    if (previous === undefined) {
                        delete process.env.COPILOT_HOME;
                    } else {
                        process.env.COPILOT_HOME = previous;
                    }
                })
            );
            if (override === undefined) {
                delete process.env.COPILOT_HOME;
            } else {
                process.env.COPILOT_HOME = override;
            }
            const userHome = URI.file('/test-user');
            const instantiationService = store.add(new TestInstantiationService());
            instantiationService.stub(
                INativeEnvironmentService,
                upcastPartial<INativeEnvironmentService>({ userHome })
            );
            const service = instantiationService.createInstance(CopilotHomeService);

            process.env.COPILOT_HOME = '/changed-after-construction';
            assert.deepStrictEqual(
                { home: service.home, source: service.source },
                {
                    home: URI.file(resolve(override || join(userHome.fsPath, '.copilot'))),
                    source: override ? 'environment' : 'userHome'
                }
            );
        });
    }
});
