/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ISessionsPartContentLayout } from '@vswork/workbench/browser/parts/sessions/sessionsPartContent.js';
import { Parts } from '@vswork/workbench/services/layout/browser/layoutService.js';

import { MobileSessionsPart } from '../../src/browser/parts/mobile/mobileSessionsPart.js';

suite('Sessions - Mobile Sessions Part', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('lays out the content at full phone dimensions', () => {
        let layoutContentsArgs: readonly [number, number] | undefined;
        let gridLayoutArgs: readonly [number, number, number, number, ISessionsPartContentLayout] | undefined;

        const part = {
            layoutService: {
                mainContainer: { classList: { contains: (className: string) => className === 'phone-layout' } },
                isVisible: (partId: string) => partId === Parts.SESSIONS_PART
            },
            layoutContents: (width: number, height: number) => {
                layoutContentsArgs = [width, height];
                return { contentSize: { width: width - 2, height: height - 4 } };
            },
            layoutContent: (
                width: number,
                height: number,
                top: number,
                left: number,
                options: ISessionsPartContentLayout
            ) => {
                gridLayoutArgs = [width, height, top, left, options];
            }
        };

        MobileSessionsPart.prototype.layout.call(part as unknown as MobileSessionsPart, 390, 796, 48, 0);

        assert.deepStrictEqual(layoutContentsArgs, [390, 796]);
        assert.deepStrictEqual(gridLayoutArgs, [388, 792, 48, 0, { phoneLayout: true, gap: undefined }]);
    });
});
