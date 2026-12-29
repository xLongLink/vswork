/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Direction, ISerializedGrid, ISerializedLeafNode, ISerializedNode } from '@vswork/core/browser/ui/grid/grid.js';
import { Orientation } from '@vswork/core/browser/ui/sash/sash.js';
import { URI } from '@vswork/core/common/uri.js';

export interface ISessionGridState {
    readonly version: 1;
    readonly grid: ISerializedGrid;
    readonly sessions: readonly {
        readonly id: string;
        readonly resource?: string;
        readonly chatResource?: string;
        readonly sticky: boolean;
    }[];
    readonly active: string;
}

export function isSessionGridLeafData(data: unknown): data is { readonly id: string } {
    return !!data && typeof data === 'object' && 'id' in data && typeof data.id === 'string';
}

export function isSessionGridState(value: unknown): value is ISessionGridState {
    if (
        !value ||
        typeof value !== 'object' ||
        !('version' in value) ||
        value.version !== 1 ||
        !('grid' in value) ||
        !value.grid ||
        typeof value.grid !== 'object' ||
        !('sessions' in value) ||
        !Array.isArray(value.sessions) ||
        !('active' in value) ||
        typeof value.active !== 'string'
    ) {
        return false;
    }
    const ids = new Set<string>();
    const resources = new Set<string | undefined>();
    const sessions: unknown[] = value.sessions;
    for (const session of sessions) {
        if (!session || typeof session !== 'object' || !('id' in session) || !('sticky' in session)) {
            return false;
        }
        const resource = 'resource' in session ? session.resource : undefined;
        const chatResource = 'chatResource' in session ? session.chatResource : undefined;
        if (
            typeof session.id !== 'string' ||
            !session.id ||
            typeof session.sticky !== 'boolean' ||
            (resource !== undefined && typeof resource !== 'string') ||
            (chatResource !== undefined && (typeof chatResource !== 'string' || !resource)) ||
            ids.has(session.id) ||
            resources.has(JSON.stringify([resource, chatResource]))
        ) {
            return false;
        }
        ids.add(session.id);
        resources.add(JSON.stringify([resource, chatResource]));
        if (resource !== undefined) {
            try {
                URI.parse(resource, true);
                if (chatResource !== undefined) {
                    URI.parse(chatResource, true);
                }
            } catch {
                return false;
            }
        }
    }
    const grid = value.grid;
    const finiteSize = (size: unknown): size is number =>
        typeof size === 'number' && Number.isFinite(size) && size >= 0;
    if (
        !ids.size ||
        ids.size > 256 ||
        !ids.has(value.active) ||
        !('orientation' in grid) ||
        (grid.orientation !== Orientation.HORIZONTAL && grid.orientation !== Orientation.VERTICAL) ||
        !('width' in grid) ||
        !finiteSize(grid.width) ||
        !('height' in grid) ||
        !finiteSize(grid.height) ||
        !('root' in grid)
    ) {
        return false;
    }
    let count = 0;
    let maximized = 0;
    const leaves = new Set<string>();
    const validNode = (node: unknown, depth: number): boolean => {
        if (
            ++count > 1024 ||
            depth > 32 ||
            !node ||
            typeof node !== 'object' ||
            !('size' in node) ||
            !finiteSize(node.size) ||
            !('type' in node) ||
            !('data' in node) ||
            ('visible' in node && typeof node.visible !== 'boolean')
        ) {
            return false;
        }
        if (node.type === 'branch') {
            return (
                Array.isArray(node.data) &&
                node.data.length > 0 &&
                node.data.every((child) => validNode(child, depth + 1))
            );
        }
        if (
            depth === 0 ||
            node.type !== 'leaf' ||
            !isSessionGridLeafData(node.data) ||
            !ids.has(node.data.id) ||
            leaves.has(node.data.id)
        ) {
            return false;
        }
        if ('maximized' in node) {
            if (typeof node.maximized !== 'boolean' || (node.maximized && ++maximized > 1)) {
                return false;
            }
        }
        leaves.add(node.data.id);
        return true;
    };
    return validNode(grid.root, 0) && leaves.size === ids.size;
}

/** Remap or prune unavailable bindings without inverting branch orientation. */
export function projectSessionGrid(
    grid: ISerializedGrid,
    map: (id: string) => string | undefined
): ISerializedGrid | undefined {
    const leaves = new Map<string, ISerializedLeafNode>();
    const project = (node: ISerializedNode): ISerializedNode | undefined => {
        if (node.type === 'leaf') {
            if (!isSessionGridLeafData(node.data)) {
                throw new Error('Invalid session grid leaf');
            }
            const id = map(node.data.id);
            if (id === undefined) {
                return undefined;
            }
            const existing = leaves.get(id);
            if (existing) {
                if (node.maximized) {
                    existing.maximized = true;
                }
                return undefined;
            }
            const leaf: ISerializedLeafNode = { ...node, data: { id } };
            delete leaf.visible;
            leaves.set(id, leaf);
            return leaf;
        }
        const data = node.data.flatMap((child) => {
            const projected = project(child);
            if (!projected) {
                return [];
            }
            if (projected.type !== 'branch' || projected.data.length !== 1) {
                return [projected];
            }
            const only = projected.data[0];
            if (only.type === 'leaf') {
                only.size = projected.size;
                return [only];
            }
            // Removing two branch levels preserves the parent's split orientation.
            const totalSize = only.data.reduce((total, child) => total + child.size, 0);
            for (const child of only.data) {
                child.size =
                    totalSize > 0 ? (child.size * projected.size) / totalSize : projected.size / only.data.length;
            }
            return only.data;
        });
        const branch = { ...node, data };
        delete branch.visible;
        return data.length ? branch : undefined;
    };
    const root = project(grid.root);
    return root ? { ...grid, root } : undefined;
}

/** Gives the children of each branch in saved geometry `node` equal sizes, and unmaximizes it, in place, as Reset Session Sizes does. */
export function evenSessionGrid(node: ISerializedNode): void {
    if (node.type === 'leaf') {
        delete node.maximized;
        return;
    }
    const total = node.data.reduce((sum, child) => sum + child.size, 0);
    for (const child of node.data) {
        child.size = total / node.data.length;
        evenSessionGrid(child);
    }
}

export interface ISessionGridPlacement {
    readonly reference: string;
    readonly direction: Direction;
}
