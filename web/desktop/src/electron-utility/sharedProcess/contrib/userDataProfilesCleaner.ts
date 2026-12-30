/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';

export class UserDataProfilesCleaner extends Disposable {
    constructor(@IUserDataProfilesService userDataProfilesService: IUserDataProfilesService) {
        super();

        const scheduler = this._register(
            new RunOnceScheduler(() => {
                userDataProfilesService.cleanUp()?.catch(onUnexpectedError);
            }, 10 * 1000 /* after 10s */)
        );
        scheduler.schedule();
    }
}
