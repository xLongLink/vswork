/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { isUriComponents, URI, UriComponents, UriDto } from '@vswork/core/common/uri.js';
import { IChannel, IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';

import { ILogService } from '../../log/common/log.js';
import { IUserDataProfilesService, reviveProfile } from '../../userDataProfile/common/userDataProfile.js';
import { isSyncObject } from './syncData.js';
import {
    getSyncErrorForLog,
    ISyncResourceHandle,
    IUserDataManualSyncTask,
    IUserDataSyncResource,
    IUserDataSyncResourceConflicts,
    IUserDataSyncResourceError,
    IUserDataSyncService,
    IUserDataSyncTask,
    SyncResource,
    SyncStatus,
    UserDataSyncError
} from './userDataSync.js';

type ManualSyncTaskEvent<T> = { manualSyncTaskId: string; data: T };

function toArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [value];
}

function isUriArgs(args: unknown, count = 1): args is UriComponents[] {
    return Array.isArray(args) && args.length >= count && args.every(isUriComponents);
}

function isHandleArgs(args: unknown): args is [UriDto<ISyncResourceHandle>] {
    if (!Array.isArray(args)) return false;
    const handle: unknown = args[0];
    return isSyncObject(handle) && typeof handle.created === 'number' && isUriComponents(handle.uri);
}

function isAcceptArgs(
    args: unknown
): args is [UriDto<IUserDataSyncResource>, UriComponents, string | null | undefined, boolean | { force: boolean }] {
    if (!Array.isArray(args)) return false;
    const [resource, uri, content, apply] = toArray(args);
    return (
        isSyncObject(resource) &&
        Object.values(SyncResource).some((value) => value === resource.syncResource) &&
        isSyncObject(resource.profile) &&
        isUriComponents(uri) &&
        (content === undefined || content === null || typeof content === 'string') &&
        (typeof apply === 'boolean' || (isSyncObject(apply) && typeof apply.force === 'boolean'))
    );
}

function reviewSyncResource(
    syncResource: UriDto<IUserDataSyncResource>,
    userDataProfilesService: IUserDataProfilesService
): IUserDataSyncResource {
    return {
        ...syncResource,
        profile: reviveProfile(syncResource.profile, userDataProfilesService.profilesHome.scheme)
    };
}

function reviewSyncResourceHandle(syncResourceHandle: UriDto<ISyncResourceHandle>): ISyncResourceHandle {
    return { created: syncResourceHandle.created, uri: URI.revive(syncResourceHandle.uri) };
}

export class UserDataSyncServiceChannel implements IServerChannel {
    private readonly manualSyncTasks = new Map<string, IUserDataManualSyncTask>();
    private readonly onManualSynchronizeResources = new Emitter<ManualSyncTaskEvent<[SyncResource, URI[]][]>>();

    constructor(
        private readonly service: IUserDataSyncService,
        private readonly userDataProfilesService: IUserDataProfilesService,
        private readonly logService: ILogService
    ) {}

    listen<T>(_: unknown, event: string): Event<T>;
    listen(_: unknown, event: string): Event<unknown> {
        switch (event) {
            // sync
            case 'onDidChangeStatus':
                return this.service.onDidChangeStatus;
            case 'onDidChangeConflicts':
                return this.service.onDidChangeConflicts;
            case 'onDidChangeLocal':
                return this.service.onDidChangeLocal;
            case 'onDidChangeLastSyncTime':
                return this.service.onDidChangeLastSyncTime;
            case 'onSyncErrors':
                return this.service.onSyncErrors;
            case 'onDidResetLocal':
                return this.service.onDidResetLocal;
            case 'onDidResetRemote':
                return this.service.onDidResetRemote;

            // manual sync
            case 'manualSync/onSynchronizeResources':
                return this.onManualSynchronizeResources.event;
        }

        throw new Error(`[UserDataSyncServiceChannel] Event not found: ${event}`);
    }

    call<T>(context: unknown, command: string, args?: unknown): Promise<T>;
    async call(_context: unknown, command: string, args?: unknown): Promise<unknown> {
        try {
            return await this._call(command, args);
        } catch (e) {
            this.logService.error(getSyncErrorForLog(e));
            throw e;
        }
    }

    private async _call(command: string, args: unknown): Promise<unknown> {
        switch (command) {
            // sync
            case '_getInitialData':
                return Promise.resolve([this.service.status, this.service.conflicts, this.service.lastSyncTime]);
            case 'reset':
                return this.service.reset();
            case 'resetRemote':
                return this.service.resetRemote();
            case 'resetLocal':
                return this.service.resetLocal();
            case 'hasPreviouslySynced':
                return this.service.hasPreviouslySynced();
            case 'hasLocalData':
                return this.service.hasLocalData();
            case 'resolveContent':
                if (!isUriArgs(args)) throw new Error('Invalid resource');
                return this.service.resolveContent(URI.revive(args[0]));
            case 'accept':
                if (!isAcceptArgs(args)) throw new Error('Invalid accept arguments');
                return this.service.accept(
                    reviewSyncResource(args[0], this.userDataProfilesService),
                    URI.revive(args[1]),
                    args[2],
                    args[3]
                );
            case 'replace':
                if (!isHandleArgs(args)) throw new Error('Invalid handle');
                return this.service.replace(reviewSyncResourceHandle(args[0]));
            case 'cleanUpRemoteData':
                return this.service.cleanUpRemoteData();
            case 'getRemoteActivityData':
                if (!isUriArgs(args)) throw new Error('Invalid resource');
                return this.service.saveRemoteActivityData(URI.revive(args[0]));
            case 'extractActivityData':
                if (!isUriArgs(args, 2)) throw new Error('Invalid resources');
                return this.service.extractActivityData(URI.revive(args[0]), URI.revive(args[1]));

            case 'createManualSyncTask':
                return this.createManualSyncTask();
        }

        // manual sync
        if (command.startsWith('manualSync/')) {
            const manualSyncTaskCommand = command.substring('manualSync/'.length);
            if (!Array.isArray(args) || typeof args[0] !== 'string') {
                throw new Error('Invalid task id');
            }
            const manualSyncTaskId = args[0];
            const manualSyncTask = this.getManualSyncTask(manualSyncTaskId);

            switch (manualSyncTaskCommand) {
                case 'merge':
                    return manualSyncTask.merge();
                case 'apply':
                    return manualSyncTask
                        .apply()
                        .then(() => this.manualSyncTasks.delete(this.createKey(manualSyncTask.id)));
                case 'stop':
                    return manualSyncTask
                        .stop()
                        .finally(() => this.manualSyncTasks.delete(this.createKey(manualSyncTask.id)));
            }
        }

        throw new Error('Invalid call');
    }

    private getManualSyncTask(manualSyncTaskId: string): IUserDataManualSyncTask {
        const manualSyncTask = this.manualSyncTasks.get(this.createKey(manualSyncTaskId));
        if (!manualSyncTask) {
            throw new Error(`Manual sync taks not found: ${manualSyncTaskId}`);
        }
        return manualSyncTask;
    }

    private async createManualSyncTask(): Promise<string> {
        const manualSyncTask = await this.service.createManualSyncTask();
        this.manualSyncTasks.set(this.createKey(manualSyncTask.id), manualSyncTask);
        return manualSyncTask.id;
    }

    private createKey(manualSyncTaskId: string): string {
        return `manualSyncTask-${manualSyncTaskId}`;
    }
}

export class UserDataSyncServiceChannelClient extends Disposable implements IUserDataSyncService {
    declare readonly _serviceBrand: undefined;

    private readonly channel: IChannel;

    private _status: SyncStatus = SyncStatus.Uninitialized;
    get status(): SyncStatus {
        return this._status;
    }
    private _onDidChangeStatus: Emitter<SyncStatus> = this._register(new Emitter<SyncStatus>());
    readonly onDidChangeStatus: Event<SyncStatus> = this._onDidChangeStatus.event;

    get onDidChangeLocal(): Event<SyncResource> {
        return this.channel.listen<SyncResource>('onDidChangeLocal');
    }

    private _conflicts: IUserDataSyncResourceConflicts[] = [];
    get conflicts(): IUserDataSyncResourceConflicts[] {
        return this._conflicts;
    }
    private _onDidChangeConflicts = this._register(new Emitter<IUserDataSyncResourceConflicts[]>());
    readonly onDidChangeConflicts = this._onDidChangeConflicts.event;

    private _lastSyncTime: number | undefined = undefined;
    get lastSyncTime(): number | undefined {
        return this._lastSyncTime;
    }
    private _onDidChangeLastSyncTime: Emitter<number> = this._register(new Emitter<number>());
    readonly onDidChangeLastSyncTime: Event<number> = this._onDidChangeLastSyncTime.event;

    private _onSyncErrors = this._register(new Emitter<IUserDataSyncResourceError[]>());
    readonly onSyncErrors = this._onSyncErrors.event;

    get onDidResetLocal(): Event<void> {
        return this.channel.listen<void>('onDidResetLocal');
    }
    get onDidResetRemote(): Event<void> {
        return this.channel.listen<void>('onDidResetRemote');
    }

    constructor(
        userDataSyncChannel: IChannel,
        @IUserDataProfilesService
        private readonly userDataProfilesService: IUserDataProfilesService
    ) {
        super();
        this.channel = {
            call<T>(command: string, arg?: unknown, cancellationToken?: CancellationToken): Promise<T> {
                return userDataSyncChannel.call(command, arg, cancellationToken).then(null, (error) => {
                    throw UserDataSyncError.toUserDataSyncError(error);
                });
            },
            listen<T>(event: string, arg?: unknown): Event<T> {
                return userDataSyncChannel.listen(event, arg);
            }
        };
        this.channel
            .call<[SyncStatus, IUserDataSyncResourceConflicts[], number | undefined]>('_getInitialData')
            .then(([status, conflicts, lastSyncTime]) => {
                this.updateStatus(status)?.catch(onUnexpectedError);
                this.updateConflicts(conflicts)?.catch(onUnexpectedError);
                if (lastSyncTime) {
                    this.updateLastSyncTime(lastSyncTime);
                }
                this._register(
                    this.channel.listen<SyncStatus>('onDidChangeStatus')((status) => this.updateStatus(status))
                );
                this._register(
                    this.channel.listen<number>('onDidChangeLastSyncTime')((lastSyncTime) =>
                        this.updateLastSyncTime(lastSyncTime)
                    )
                );
            })
            .catch(onUnexpectedError);
        this._register(
            this.channel.listen<IUserDataSyncResourceConflicts[]>('onDidChangeConflicts')((conflicts) =>
                this.updateConflicts(conflicts)
            )
        );
        this._register(
            this.channel.listen<IUserDataSyncResourceError[]>('onSyncErrors')((errors) =>
                this._onSyncErrors.fire(
                    errors.map((syncError) => ({
                        ...syncError,
                        error: UserDataSyncError.toUserDataSyncError(syncError.error)
                    }))
                )
            )
        );
    }

    createSyncTask(): Promise<IUserDataSyncTask> {
        throw new Error('not supported');
    }

    async createManualSyncTask(): Promise<IUserDataManualSyncTask> {
        const id = await this.channel.call<string>('createManualSyncTask');
        const channel = this.channel;
        const manualSyncTaskChannelClient = new ManualSyncTaskChannelClient(id, {
            async call<T>(command: string, arg?: unknown, cancellationToken?: CancellationToken): Promise<T> {
                return channel.call<T>(`manualSync/${command}`, [id, ...toArray(arg)], cancellationToken);
            },
            listen<T>(): Event<T> {
                throw new Error('not supported');
            }
        });
        return manualSyncTaskChannelClient;
    }

    reset(): Promise<void> {
        return this.channel.call('reset');
    }

    resetRemote(): Promise<void> {
        return this.channel.call('resetRemote');
    }

    resetLocal(): Promise<void> {
        return this.channel.call('resetLocal');
    }

    hasPreviouslySynced(): Promise<boolean> {
        return this.channel.call('hasPreviouslySynced');
    }

    hasLocalData(): Promise<boolean> {
        return this.channel.call('hasLocalData');
    }

    accept(
        syncResource: IUserDataSyncResource,
        resource: URI,
        content: string | null | undefined,
        apply: boolean | { force: boolean }
    ): Promise<void> {
        return this.channel.call('accept', [syncResource, resource, content, apply]);
    }

    resolveContent(resource: URI): Promise<string | null> {
        return this.channel.call('resolveContent', [resource]);
    }

    cleanUpRemoteData(): Promise<void> {
        return this.channel.call('cleanUpRemoteData');
    }

    replace(syncResourceHandle: ISyncResourceHandle): Promise<void> {
        return this.channel.call('replace', [syncResourceHandle]);
    }

    saveRemoteActivityData(location: URI): Promise<void> {
        return this.channel.call('getRemoteActivityData', [location]);
    }

    extractActivityData(activityDataResource: URI, location: URI): Promise<void> {
        return this.channel.call('extractActivityData', [activityDataResource, location]);
    }

    private updateStatus(status: SyncStatus): Promise<void> {
        return asPromise(() => {
            this._status = status;
            this._onDidChangeStatus.fire(status);
        });
    }

    private updateConflicts(conflicts: IUserDataSyncResourceConflicts[]): Promise<void> {
        return asPromise(() => {
            // Revive URIs
            this._conflicts = conflicts.map((syncConflict) => ({
                syncResource: syncConflict.syncResource,
                profile: reviveProfile(syncConflict.profile, this.userDataProfilesService.profilesHome.scheme),
                conflicts: syncConflict.conflicts.map((r) => ({
                    ...r,
                    baseResource: URI.revive(r.baseResource),
                    localResource: URI.revive(r.localResource),
                    remoteResource: URI.revive(r.remoteResource),
                    previewResource: URI.revive(r.previewResource)
                }))
            }));
            this._onDidChangeConflicts.fire(this._conflicts);
        });
    }

    private updateLastSyncTime(lastSyncTime: number): void {
        if (this._lastSyncTime !== lastSyncTime) {
            this._lastSyncTime = lastSyncTime;
            this._onDidChangeLastSyncTime.fire(lastSyncTime);
        }
    }
}

class ManualSyncTaskChannelClient extends Disposable implements IUserDataManualSyncTask {
    constructor(
        readonly id: string,
        private readonly channel: IChannel
    ) {
        super();
    }

    async merge(): Promise<void> {
        return this.channel.call('merge');
    }

    async apply(): Promise<void> {
        return this.channel.call('apply');
    }

    stop(): Promise<void> {
        return this.channel.call('stop');
    }

    override dispose(): void {
        this.channel.call('dispose')?.catch(onUnexpectedError);
        super.dispose();
    }
}
