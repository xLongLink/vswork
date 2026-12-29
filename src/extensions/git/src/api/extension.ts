/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event, EventEmitter } from 'vscode';

import { CloneManager } from '../cloneManager';
import { Model } from '../model';
import { ApiImpl, ApiRepository } from './api1';
import type { API, GitExtension, Repository } from './git';

function deprecated<T extends unknown[], R>(
    _target: unknown,
    key: string | symbol,
    descriptor: TypedPropertyDescriptor<(...args: T) => R>
): void {
    if (typeof descriptor.value !== 'function') {
        throw new Error('not supported');
    }

    const original = descriptor.value;
    descriptor.value = function (this: unknown, ...args: T) {
        console.warn(`Git extension API method '${String(key)}' is deprecated.`);
        return original.apply(this, args);
    };
}

export class GitExtensionImpl implements GitExtension {
    enabled: boolean = false;

    private _onDidChangeEnablement = new EventEmitter<boolean>();
    readonly onDidChangeEnablement: Event<boolean> = this._onDidChangeEnablement.event;

    private _model: Model | undefined = undefined;
    private _cloneManager: CloneManager | undefined = undefined;

    set model(model: Model | undefined) {
        this._model = model;

        const enabled = !!model;

        if (this.enabled === enabled) {
            return;
        }

        this.enabled = enabled;
        this._onDidChangeEnablement.fire(this.enabled);
    }

    get model(): Model | undefined {
        return this._model;
    }

    set cloneManager(cloneManager: CloneManager | undefined) {
        this._cloneManager = cloneManager;
    }

    constructor(privates?: { model: Model; cloneManager: CloneManager }) {
        if (privates) {
            this.enabled = true;
            this._model = privates.model;
            this._cloneManager = privates.cloneManager;
        }
    }

    @deprecated
    getGitPath(): Promise<string> {
        if (!this._model) {
            return Promise.reject(new Error('Git model not found'));
        }

        return Promise.resolve(this._model.git.path);
    }

    @deprecated
    getRepositories(): Promise<Repository[]> {
        if (!this._model) {
            return Promise.reject(new Error('Git model not found'));
        }

        return Promise.resolve(this._model.repositories.map((repository) => new ApiRepository(repository)));
    }

    getAPI(version: number): API {
        if (!this._model || !this._cloneManager) {
            throw new Error('Git model not found');
        }

        if (version !== 1) {
            throw new Error(`No API version ${version} found.`);
        }

        return new ApiImpl({ model: this._model, cloneManager: this._cloneManager });
    }
}
