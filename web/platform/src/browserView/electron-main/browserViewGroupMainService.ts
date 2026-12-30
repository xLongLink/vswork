/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableMap } from '@vswork/core/common/lifecycle.js';
import { generateUuid } from '@vswork/core/common/uuid.js';

import { createDecorator, IInstantiationService } from '../../instantiation/common/instantiation.js';
import { ISandboxNetworkRestrictions } from '../../sandbox/common/sandboxSettingsResolutionHelper.js';
import { IBrowserViewCreationContext } from '../common/browserView.js';
import { IBrowserViewGroupFilter, IBrowserViewGroupService } from '../common/browserViewGroup.js';
import { CDPEvent, CDPRequest, CDPResponse } from '../common/cdp/types.js';
import { BrowserViewGroup } from './browserViewGroup.js';
import { IBrowserViewMainService } from './browserViewMainService.js';

export const IBrowserViewGroupMainService =
    createDecorator<IBrowserViewGroupMainService>('browserViewGroupMainService');

export interface IBrowserViewGroupMainService extends IBrowserViewGroupService {
    readonly _serviceBrand: undefined;
}

/**
 * Main-process service that manages {@link BrowserViewGroup} instances.
 *
 * Implements {@link IBrowserViewGroupService} so it can be surfaced to
 * the workbench/shared process via {@link ProxyChannel}.
 */
export class BrowserViewGroupMainService extends Disposable implements IBrowserViewGroupMainService {
    declare readonly _serviceBrand: undefined;

    private readonly groups = this._register(new DisposableMap<string, BrowserViewGroup>());

    constructor(
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IBrowserViewMainService
        private readonly browserViewMainService: IBrowserViewMainService
    ) {
        super();
    }

    async createGroup(filter: IBrowserViewGroupFilter, targetContext: IBrowserViewCreationContext): Promise<string> {
        const id = generateUuid();
        const group = this.instantiationService.createInstance(BrowserViewGroup, id, filter, targetContext);
        this.groups.set(id, group);

        Event.once(group.onDidDestroy)(() => {
            this.groups.deleteAndLeak(id);
        });

        try {
            await group.activate();
            return id;
        } catch (error) {
            this.groups.deleteAndDispose(id);
            throw error;
        }
    }

    setSessionNetworkRestrictions(sessionId: string, restrictions: ISandboxNetworkRestrictions): Promise<void> {
        return this.browserViewMainService.setSessionNetworkRestrictions(sessionId, restrictions);
    }

    destroyGroup(groupId: string): Promise<void> {
        return asPromise(() => {
            this.groups.deleteAndDispose(groupId);
        });
    }

    async sendCDPMessage(groupId: string, message: CDPRequest): Promise<void> {
        return this._getGroup(groupId).debugger.sendMessage(message);
    }

    onDynamicDidDestroy(groupId: string): Event<void> {
        return this._getGroup(groupId).onDidDestroy;
    }

    onDynamicCDPMessage(groupId: string): Event<CDPResponse | CDPEvent> {
        return this._getGroup(groupId).debugger.onMessage;
    }

    /**
     * Get a group or throw if not found.
     */
    private _getGroup(groupId: string): BrowserViewGroup {
        const group = this.groups.get(groupId);
        if (!group) {
            throw new Error(`Browser view group ${groupId} not found`);
        }
        return group;
    }
}
