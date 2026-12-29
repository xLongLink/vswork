/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IPager } from '@vswork/core/common/paging.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    ExtensionBlockingOrigin,
    ExtensionBlockingScope
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';

import { IToolInvocation } from '../../../../src/contrib/chat/common/tools/languageModelToolsService.js';
import {
    ExtensionState,
    IExtension,
    IExtensionsWorkbenchService
} from '../../../../src/contrib/extensions/common/extensions.js';
import { SearchExtensionsTool } from '../../../../src/contrib/extensions/common/searchExtensionsTool.js';

suite('SearchExtensionsTool', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('excludes blocked extensions', async () => {
        const blocked = anExtension('pub.blocked', {
            origin: ExtensionBlockingOrigin.Policy,
            scope: ExtensionBlockingScope.Extension
        });
        const allowed = anExtension('pub.allowed');
        const extensionWorkbenchService = <IExtensionsWorkbenchService>(
            Object.create({
                queryGallery: (): Promise<IPager<IExtension>> => asPromise(() => aPage()),
                getExtensions: (): Promise<IExtension[]> => Promise.resolve([blocked, allowed])
            })
        );
        const tool = new SearchExtensionsTool(extensionWorkbenchService);
        const invocation: IToolInvocation = {
            callId: 'call',
            toolId: 'extensions',
            parameters: { ids: [blocked.identifier.id, allowed.identifier.id] },
            context: undefined
        };

        const result = await tool.invoke(invocation, null!, null!, CancellationToken.None);

        assert.deepStrictEqual(result.toolResultDetails, {
            input: '{"ids":["pub.blocked","pub.allowed"]}',
            output: [{ type: 'embed', isText: true, value: '["pub.allowed"]' }]
        });
    });
});

function anExtension(id: string, blockingInfo?: IExtension['blockingInfo']): IExtension {
    return <IExtension>(
        Object.create({
            identifier: { id },
            displayName: id,
            description: '',
            state: ExtensionState.Uninstalled,
            installCount: 0,
            rating: 0,
            categories: [],
            gallery: { tags: [] },
            deprecationInfo: undefined,
            isMalicious: false,
            blockingInfo
        })
    );
}

function aPage(...extensions: IExtension[]): IPager<IExtension> {
    return {
        firstPage: extensions,
        total: extensions.length,
        pageSize: extensions.length,
        getPage: () => Promise.resolve([])
    };
}
