/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createSingleCallFunction } from '@vswork/core/common/functional.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { IChatRendererDelegate } from '../chatListRenderer.js';
import { ChatEditorOptions } from '../chatOptions.js';
import { IDisposableReference, KeyedResourcePool, ResourcePool } from './chatCollections.js';
import { CodeBlockPart, CodeCompareBlockPart } from './codeBlockPart.js';

export class EditorPool extends Disposable {
    private readonly _pool: KeyedResourcePool<CodeBlockPart>;

    inUse(): Iterable<CodeBlockPart> {
        return this._pool.inUse;
    }

    constructor(
        options: ChatEditorOptions,
        delegate: IChatRendererDelegate,
        overflowWidgetsDomNode: HTMLElement | undefined,
        private readonly isSimpleWidget: boolean = false,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super();
        this._pool = this._register(
            new KeyedResourcePool(
                () => {
                    return instantiationService.createInstance(
                        CodeBlockPart,
                        options,
                        MenuId.ChatCodeBlock,
                        delegate,
                        overflowWidgetsDomNode,
                        this.isSimpleWidget
                    );
                },
                { maxIdleSize: 2 }
            )
        );
    }

    get(key: string): IDisposableReference<CodeBlockPart> {
        const codeBlock = this._pool.get(key);
        let stale = false;
        return {
            object: codeBlock,
            isStale: () => stale,
            dispose: createSingleCallFunction(() => {
                codeBlock.reset();
                stale = true;
                this._pool.release(codeBlock, key);
            })
        };
    }

    clear(): void {
        this._pool.clear();
    }
}

export class DiffEditorPool extends Disposable {
    private readonly _pool: ResourcePool<CodeCompareBlockPart>;

    public inUse(): Iterable<CodeCompareBlockPart> {
        return this._pool.inUse;
    }

    constructor(
        options: ChatEditorOptions,
        delegate: IChatRendererDelegate,
        overflowWidgetsDomNode: HTMLElement | undefined,
        private readonly isSimpleWidget: boolean = false,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super();
        this._pool = this._register(
            new ResourcePool(() => {
                return instantiationService.createInstance(
                    CodeCompareBlockPart,
                    options,
                    MenuId.ChatCompareBlock,
                    delegate,
                    overflowWidgetsDomNode,
                    this.isSimpleWidget
                );
            })
        );
    }

    get(): IDisposableReference<CodeCompareBlockPart> {
        const codeBlock = this._pool.get();
        let stale = false;
        return {
            object: codeBlock,
            isStale: () => stale,
            dispose: createSingleCallFunction(() => {
                codeBlock.reset();
                stale = true;
                this._pool.release(codeBlock);
            })
        };
    }

    clear(): void {
        this._pool.clear();
    }
}
