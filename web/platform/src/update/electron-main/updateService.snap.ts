/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import { realpath, watch } from 'fs';

import { asPromise, timeout } from '@vswork/core/common/async.js';
import { getErrorMessage, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import * as path from '@vswork/core/common/path.js';

import { IEnvironmentMainService } from '../../environment/electron-main/environmentMainService.js';
import { ILifecycleMainService } from '../../lifecycle/electron-main/lifecycleMainService.js';
import { ILogService } from '../../log/common/log.js';
import { IMeteredConnectionService } from '../../meteredConnection/common/meteredConnection.js';
import { AvailableForDownload, IUpdateService, State, StateType, UpdateType } from '../common/update.js';

abstract class AbstractUpdateService implements IUpdateService {
    declare readonly _serviceBrand: undefined;

    private _state: State = State.Uninitialized;

    private readonly _onStateChange = new Emitter<State>();
    readonly onStateChange: Event<State> = this._onStateChange.event;

    get state(): State {
        return this._state;
    }

    protected setState(state: State): void {
        this.logService.info('update#setState', state.type);
        this._state = state;
        this._onStateChange.fire(state);

        // Clear transient one-time properties from Idle state after delivering the event.
        // This prevents new windows from seeing stale error/notAvailable messages.
        if (state.type === StateType.Idle && (state.error || state.notAvailable)) {
            this._state = State.Idle(state.updateType);
        }
    }

    constructor(
        @ILifecycleMainService
        private readonly lifecycleMainService: ILifecycleMainService,
        @IEnvironmentMainService environmentMainService: IEnvironmentMainService,
        @ILogService protected logService: ILogService,
        @IMeteredConnectionService
        protected readonly meteredConnectionService: IMeteredConnectionService
    ) {
        if (environmentMainService.disableUpdates) {
            this.logService.info('update#ctor - updates are disabled');
            return;
        }

        this.setState(State.Idle(this.getUpdateType()));

        // Start checking for updates after 30 seconds
        this.scheduleCheckForUpdates(30 * 1000).then(undefined, (err: unknown) =>
            this.logService.error(err instanceof Error ? err : String(err))
        );
    }

    private scheduleCheckForUpdates(delay = 60 * 60 * 1000): Promise<void> {
        return timeout(delay)
            .then(() => this.checkForUpdates(false))
            .then(() => {
                // Check again after 1 hour
                return this.scheduleCheckForUpdates(60 * 60 * 1000);
            });
    }

    checkForUpdates(explicit: boolean): Promise<void> {
        return asPromise(() => {
            this.logService.trace('update#checkForUpdates, state = ', this.state.type);

            if (this.state.type !== StateType.Idle) {
                return;
            }

            this.doCheckForUpdates(explicit);
        });
    }

    async downloadUpdate(explicit: boolean): Promise<void> {
        this.logService.trace('update#downloadUpdate, state = ', this.state.type);

        if (this.state.type !== StateType.AvailableForDownload) {
            return;
        }

        if (!explicit && this.meteredConnectionService.isConnectionMetered) {
            this.logService.info('update#downloadUpdate - skipping download because connection is metered');
            return;
        }

        await this.doDownloadUpdate(this.state);
    }

    protected doDownloadUpdate(_state: AvailableForDownload): Promise<void> {
        return Promise.resolve(undefined);
    }

    async applyUpdate(): Promise<void> {
        this.logService.trace('update#applyUpdate, state = ', this.state.type);

        if (this.state.type !== StateType.Downloaded) {
            return;
        }

        await this.doApplyUpdate();
    }

    protected doApplyUpdate(): Promise<void> {
        return Promise.resolve(undefined);
    }

    quitAndInstall(): Promise<void> {
        this.logService.trace('update#quitAndInstall, state = ', this.state.type);

        if (this.state.type !== StateType.Ready) {
            return Promise.resolve(undefined);
        }

        // Remember the Ready state so we can restore it if the quit is vetoed
        const readyState = this.state;

        this.setState(State.Restarting(this.state.update));
        this.logService.trace('update#quitAndInstall(): before lifecycle quit()');

        this.lifecycleMainService
            .quit(true /* will restart */)
            .then((vetod) => {
                this.logService.trace(`update#quitAndInstall(): after lifecycle quit() with veto: ${vetod}`);
                if (vetod) {
                    this.logService.info('update#quitAndInstall(): quit was vetoed, restoring Ready state');
                    this.setState(readyState);
                    return;
                }

                this.logService.trace('update#quitAndInstall(): running raw#quitAndInstall()');
                this.doQuitAndInstall();
            })
            .catch(onUnexpectedError);

        return Promise.resolve(undefined);
    }

    protected getUpdateType(): UpdateType {
        return UpdateType.Snap;
    }

    protected doQuitAndInstall(): void {
        // noop
    }

    async setInternalOrg(_internalOrg: string | undefined): Promise<void> {
        // noop - not applicable for snap
    }

    async setEarlyStagingDefault(_enabled: boolean): Promise<void> {
        // noop - not applicable for snap
    }

    abstract isLatestVersion(): Promise<boolean | undefined>;

    async _applySpecificUpdate(_packagePath: string): Promise<void> {
        // noop
    }

    protected abstract doCheckForUpdates(explicit: boolean): void;
}

export class SnapUpdateService extends AbstractUpdateService {
    constructor(
        private snap: string,
        private snapRevision: string,
        @ILifecycleMainService lifecycleMainService: ILifecycleMainService,
        @IEnvironmentMainService environmentMainService: IEnvironmentMainService,
        @ILogService logService: ILogService,
        @IMeteredConnectionService
        meteredConnectionService: IMeteredConnectionService
    ) {
        super(lifecycleMainService, environmentMainService, logService, meteredConnectionService);

        const watcher = watch(path.dirname(this.snap));
        const onChange = Event.fromNodeEventEmitter(watcher, 'change', (_, fileName: string) => fileName);
        const onCurrentChange = Event.filter(onChange, (n) => n === 'current');
        const onDebouncedCurrentChange = Event.debounce(onCurrentChange, (_, e) => e, 2000);
        const listener = onDebouncedCurrentChange(() => this.checkForUpdates(false));

        Event.once(lifecycleMainService.onWillShutdown)(() => {
            listener.dispose();
            watcher.close();
        });
    }

    protected doCheckForUpdates(): void {
        this.setState(State.CheckingForUpdates(false));
        this.isUpdateAvailable().then(
            (result) => {
                if (result) {
                    this.setState(State.Ready({ version: 'something' }, false, false));
                } else {
                    this.setState(State.Idle(UpdateType.Snap, undefined, undefined));
                }
            },
            (err: unknown) => {
                this.logService.error(err instanceof Error ? err : String(err));
                this.setState(State.Idle(UpdateType.Snap, getErrorMessage(err)));
            }
        );
    }

    protected override doQuitAndInstall(): void {
        this.logService.trace('update#quitAndInstall(): running raw#quitAndInstall()');

        // Allow 3 seconds for VS Code to close
        spawn('sleep 3 && ' + path.basename(process.argv[0]), { shell: true, detached: true, stdio: 'ignore' });
    }

    private async isUpdateAvailable(): Promise<boolean> {
        const resolvedCurrentSnapPath = await new Promise<string>((c, e) => {
            realpath(`${path.dirname(this.snap)}/current`, (err, r) => (err ? e(err) : c(r)));
        });
        const currentRevision = path.basename(resolvedCurrentSnapPath);
        return this.snapRevision !== currentRevision;
    }

    isLatestVersion(): Promise<boolean | undefined> {
        return this.isUpdateAvailable().then(undefined, (_err) => {
            this.logService.error('update#checkForSnapUpdate(): Could not get realpath of application.');
            return undefined;
        });
    }
}
