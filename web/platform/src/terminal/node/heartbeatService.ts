/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '@vswork/core/common/event.js';
import { Disposable, toDisposable } from '@vswork/core/common/lifecycle.js';

import { HeartbeatConstants, IHeartbeatService } from '../common/terminal.js';

export class HeartbeatService extends Disposable implements IHeartbeatService {
    private readonly _onBeat = this._register(new Emitter<void>());
    readonly onBeat = this._onBeat.event;

    constructor() {
        super();

        const interval = setInterval(() => {
            this._onBeat.fire();
        }, HeartbeatConstants.BeatInterval);
        this._register(toDisposable(() => clearInterval(interval)));
    }
}
