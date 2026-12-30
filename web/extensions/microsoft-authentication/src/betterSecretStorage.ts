/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event, EventEmitter, ExtensionContext, SecretStorage, SecretStorageChangeEvent } from 'vscode';

import { parseStringArray } from './common/storage';
import Logger from './logger';

export interface IDidChangeInOtherWindowEvent<T> {
    added: string[];
    updated: string[];
    removed: Array<{ key: string; value: T }>;
}

export class BetterTokenStorage<T> {
    // set before and after _tokensPromise is set so getTokens can handle multiple operations.
    private _operationInProgress = false;
    // the current state. Don't use this directly and call getTokens() so that you ensure you
    // have awaited for all operations.
    private _tokensPromise: Promise<Map<string, T>>;

    // The vscode SecretStorage instance for this extension.
    private readonly _secretStorage: SecretStorage;

    private _didChangeInOtherWindow = new EventEmitter<IDidChangeInOtherWindowEvent<T>>();
    public onDidChangeInOtherWindow: Event<IDidChangeInOtherWindowEvent<T>> = this._didChangeInOtherWindow.event;

    /**
     *
     * @param keylistKey The key in the secret storage that will hold the list of keys associated with this instance of BetterTokenStorage
     * @param context the vscode Context used to register disposables and retreive the vscode.SecretStorage for this instance of VS Code
     */
    constructor(
        private keylistKey: string,
        context: ExtensionContext,
        private readonly parseSecret: (secret: string) => T
    ) {
        this._secretStorage = context.secrets;
        context.subscriptions.push(context.secrets.onDidChange((e) => this.handleSecretChange(e)));
        this._tokensPromise = this.initialize();
    }

    private async initialize(): Promise<Map<string, T>> {
        const tokens = new Map<string, T>();
        let keyList: string | undefined;
        try {
            keyList = await this._secretStorage.get(this.keylistKey);
        } catch (err) {
            Logger.error(String(err));
            return tokens;
        }
        if (!keyList) {
            return tokens;
        }
        const results = await Promise.allSettled(
            parseStringArray(keyList).map(async (key) => ({ key, value: await this._secretStorage.get(key) }))
        );
        for (const result of results) {
            if (result.status === 'rejected') {
                Logger.error(String(result.reason));
            } else if (result.value.value) {
                tokens.set(result.value.key, this.parseSecret(result.value.value));
            } else {
                Logger.error('Key was not found in SecretStorage.');
            }
        }
        return tokens;
    }

    async get(key: string): Promise<T | undefined> {
        const tokens = await this.getTokens();
        return tokens.get(key);
    }

    async getAll(predicate?: (item: T) => boolean): Promise<T[]> {
        const tokens = await this.getTokens();
        const values = new Array<T>();
        for (const [_, value] of tokens) {
            if (!predicate || predicate(value)) {
                values.push(value);
            }
        }
        return values;
    }

    async store(key: string, value: T): Promise<void> {
        const tokens = await this.getTokens();

        const isAddition = !tokens.has(key);
        tokens.set(key, value);
        const valueStr = this.serializeSecret(value);
        this._operationInProgress = true;
        this._tokensPromise = new Promise((resolve, _) => {
            const promises = [this._secretStorage.store(key, valueStr)];

            // if we are adding a secret we need to update the keylist too
            if (isAddition) {
                promises.push(this.updateKeyList(tokens));
            }

            Promise.allSettled(promises)
                .then((results) => {
                    results.forEach((r) => {
                        if (r.status === 'rejected') {
                            Logger.error(String(r.reason));
                        }
                    });
                    resolve(tokens);
                })
                .catch(() => console.error('microsoft-authentication: store failed'));
        });
        this._operationInProgress = false;
    }

    async delete(key: string): Promise<void> {
        const tokens = await this.getTokens();
        if (!tokens.has(key)) {
            return;
        }
        tokens.delete(key);

        this._operationInProgress = true;
        this._tokensPromise = new Promise((resolve, _) => {
            Promise.allSettled([this._secretStorage.delete(key), this.updateKeyList(tokens)])
                .then((results) => {
                    results.forEach((r) => {
                        if (r.status === 'rejected') {
                            Logger.error(String(r.reason));
                        }
                    });
                    resolve(tokens);
                })
                .catch(() => console.error('microsoft-authentication: delete failed'));
        });
        this._operationInProgress = false;
    }

    async deleteAll(predicate?: (item: T) => boolean): Promise<void> {
        const tokens = await this.getTokens();
        const promises = [];
        for (const [key, value] of tokens) {
            if (!predicate || predicate(value)) {
                promises.push(this.delete(key));
            }
        }
        await Promise.all(promises);
    }

    private async updateKeyList(tokens: Map<string, T>) {
        const keyList = [];
        for (const [key] of tokens) {
            keyList.push(key);
        }

        const keyListStr = JSON.stringify(keyList);
        await this._secretStorage.store(this.keylistKey, keyListStr);
    }

    protected serializeSecret(secret: T): string {
        return JSON.stringify(secret);
    }

    // This is the one way to get tokens to ensure all other operations that
    // came before you have been processed.
    private async getTokens(): Promise<Map<string, T>> {
        let tokens;
        do {
            tokens = await this._tokensPromise;
        } while (this._operationInProgress);
        return tokens;
    }

    // This is a crucial function that handles whether or not the token has changed in
    // a different window of VS Code and sends the necessary event if it has.
    // Scenarios this should cover:
    // * Added in another window
    // * Updated in another window
    // * Deleted in another window
    // * Added in this window
    // * Updated in this window
    // * Deleted in this window
    private async handleSecretChange(e: SecretStorageChangeEvent) {
        const key = e.key;

        // The KeyList is only a list of keys to aid initial start up of VS Code to know which
        // Keys are associated with this handler.
        if (key === this.keylistKey) {
            return;
        }
        const tokens = await this.getTokens();

        this._operationInProgress = true;
        this._tokensPromise = new Promise((resolve, _) => {
            this._secretStorage
                .get(key)
                .then(
                    (storageSecretStr) => {
                        if (!storageSecretStr) {
                            // true -> secret was deleted in another window
                            // false -> secret was deleted in this window
                            if (tokens.has(key)) {
                                const value = tokens.get(key)!;
                                tokens.delete(key);
                                this._didChangeInOtherWindow.fire({
                                    added: [],
                                    updated: [],
                                    removed: [{ key, value }]
                                });
                            }
                            return tokens;
                        }

                        let storageSecret: T;
                        try {
                            storageSecret = this.parseSecret(storageSecretStr);
                        } catch {
                            // SecretStorage also reports changes to unrelated keys.
                            return tokens;
                        }
                        const cachedSecret = tokens.get(key);

                        if (!cachedSecret) {
                            // token was added in another window
                            tokens.set(key, storageSecret);
                            this._didChangeInOtherWindow.fire({ added: [key], updated: [], removed: [] });
                            return tokens;
                        }

                        const cachedSecretStr = this.serializeSecret(cachedSecret);
                        if (storageSecretStr !== cachedSecretStr) {
                            // token was updated in another window
                            tokens.set(key, storageSecret);
                            this._didChangeInOtherWindow.fire({ added: [], updated: [key], removed: [] });
                        }

                        // what's in our token cache and what's in storage must be the same
                        // which means this should cover the last two scenarios of
                        // Added in this window & Updated in this window.
                        return tokens;
                    },
                    (err) => {
                        Logger.error(String(err));
                        return tokens;
                    }
                )
                .then(resolve);
        });
        this._operationInProgress = false;
    }
}
