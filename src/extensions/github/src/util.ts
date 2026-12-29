/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';

import type { Repository } from './typings/git.d.ts';

export class DisposableStore {
    private disposables = new Set<vscode.Disposable>();
    private isDisposed = false;

    add(disposable: vscode.Disposable): void {
        if (this.isDisposed) {
            // The store was already disposed, so nothing would ever dispose this.
            disposable.dispose();
            return;
        }

        this.disposables.add(disposable);
    }

    dispose(): void {
        this.isDisposed = true;

        for (const disposable of this.disposables) {
            disposable.dispose();
        }

        this.disposables.clear();
    }
}

export function sequentialize<A extends unknown[], R>(
    _target: object,
    _key: string,
    descriptor: TypedPropertyDescriptor<(...args: A) => Promise<R>>
): void {
    const fn = descriptor.value;
    if (!fn) throw new Error('Expected a method');
    const current = new WeakMap<object, Promise<R>>();
    descriptor.value = function (this: object, ...args: A) {
        const run = () => fn.apply(this, args);
        const result = (current.get(this) ?? Promise.resolve()).then(run, run);
        current.set(this, result);
        return result;
    };
}

export function groupBy<T>(data: ReadonlyArray<T>, compare: (a: T, b: T) => number): T[][] {
    const result: T[][] = [];
    let currentGroup: T[] | undefined = undefined;
    for (const element of data.slice(0).sort(compare)) {
        if (!currentGroup || compare(currentGroup[0], element) !== 0) {
            currentGroup = [element];
            result.push(currentGroup);
        } else {
            currentGroup.push(element);
        }
    }
    return result;
}

export function getRepositoryFromUrl(url: string): { owner: string; repo: string } | undefined {
    const match =
        /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(\.git)?$/i.exec(url) ||
        /^git@github\.com:([^/]+)\/([^/]+?)(\.git)?$/i.exec(url);
    return match ? { owner: match[1], repo: match[2] } : undefined;
}

export function getRepositoryFromQuery(query: string): { owner: string; repo: string } | undefined {
    const match = /^([^/]+)\/([^/]+)$/i.exec(query);
    return match ? { owner: match[1], repo: match[2] } : undefined;
}

export function repositoryHasGitHubRemote(repository: Repository) {
    return !!repository.state.remotes.find((remote) =>
        remote.fetchUrl ? getRepositoryFromUrl(remote.fetchUrl) : undefined
    );
}

export function getRepositoryDefaultRemoteUrl(repository: Repository, order: string[]): string | undefined {
    const remotes = repository.state.remotes.filter(
        (remote) => remote.fetchUrl && getRepositoryFromUrl(remote.fetchUrl)
    );

    if (remotes.length === 0) {
        return undefined;
    }

    for (const name of order) {
        const remote = remotes.find((remote) => remote.name === name);

        if (remote) {
            return remote.fetchUrl;
        }
    }

    // Fallback to first remote
    return remotes[0].fetchUrl;
}

export function getRepositoryDefaultRemote(
    repository: Repository,
    order: string[]
): { owner: string; repo: string } | undefined {
    const fetchUrl = getRepositoryDefaultRemoteUrl(repository, order);
    return fetchUrl ? getRepositoryFromUrl(fetchUrl) : undefined;
}
