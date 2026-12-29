/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { resolve } from '@vswork/core/common/path.js';
import { env } from '@vswork/core/common/process.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IPathService } from '@vswork/platform/path/common/pathService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { WorkbenchCopilotHomeService } from '../../../../src/services/environment/common/copilotHomeService.js';
import { TestPathService } from '../../../browser/workbenchTestServices.js';

suite('WorkbenchCopilotHomeService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const override of [undefined, '/configured/copilot']) {
        test(`resolves the ${override ? 'configured' : 'default'} local Copilot home`, () => {
            const previous = env.COPILOT_HOME;
            store.add(
                toDisposable(() => {
                    if (previous === undefined) {
                        delete env.COPILOT_HOME;
                    } else {
                        env.COPILOT_HOME = previous;
                    }
                })
            );
            if (override === undefined) {
                delete env.COPILOT_HOME;
            } else {
                env.COPILOT_HOME = override;
            }
            const userHome = URI.file('/local/user');
            const instantiationService = store.add(new TestInstantiationService());
            instantiationService.stub(IPathService, new TestPathService(userHome));
            const service = instantiationService.createInstance(WorkbenchCopilotHomeService);

            assert.deepStrictEqual(
                { home: service.home, source: service.source },
                {
                    home: URI.file(resolve(override ?? URI.joinPath(userHome, '.copilot').fsPath)),
                    source: override ? 'environment' : 'userHome'
                }
            );
        });
    }
});
