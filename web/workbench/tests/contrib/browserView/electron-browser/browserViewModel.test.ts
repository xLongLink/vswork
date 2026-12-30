/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    BrowserViewStorageScope,
    browserZoomDefaultIndex,
    IBrowserViewService,
    IBrowserViewState
} from '@vswork/platform/browserView/common/browserView.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';

import {
    BrowserViewModel,
    createBrowserViewEventEmitters
} from '../../../../src/contrib/browserView/common/browserView.js';
import { IBrowserZoomService } from '../../../../src/contrib/browserView/common/browserZoomService.js';

suite('BrowserViewModel', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    const initialState: IBrowserViewState = {
        url: '',
        title: '',
        canGoBack: false,
        canGoForward: false,
        loading: false,
        focused: false,
        visible: false,
        isDevToolsOpen: false,
        lastScreenshot: undefined,
        lastFavicon: undefined,
        lastError: undefined,
        certificateError: undefined,
        session: { scope: BrowserViewStorageScope.Global },
        storageKeys: {},
        permissions: { origins: {} },
        browserZoomIndex: browserZoomDefaultIndex,
        elementSelectionState: { active: false, options: {} },
        isAreaSelectionActive: false,
        device: undefined,
        audiences: []
    };

    test('reflects main-process favicon state after navigation and renderer recreation', () => {
        const url = 'http://127.0.0.1:8123/';
        const favicon = 'data:image/svg+xml;base64,original';
        const failedUrl = 'http://favicon-recovery-test.invalid/';
        const error = { url: failedUrl, errorCode: -105, errorDescription: 'ERR_NAME_NOT_RESOLVED' };
        const createModel = (state: IBrowserViewState) => {
            const events = createBrowserViewEventEmitters(disposables.add(new DisposableStore()));
            const model = disposables.add(
                new BrowserViewModel(
                    'favicon-recovery',
                    { windowId: 1 },
                    { type: 'user' },
                    undefined,
                    state,
                    upcastPartial<IBrowserViewService>({
                        destroyBrowserView: async () => {},
                        setBrowserZoomIndex: async () => {}
                    }),
                    events,
                    NullTelemetryService,
                    upcastPartial<IStorageService>({}),
                    upcastPartial<IBrowserZoomService>({
                        onDidChangeZoom: Event.None,
                        getEffectiveZoomIndex: () => browserZoomDefaultIndex
                    }),
                    new NullLogService()
                )
            );
            return { model, events };
        };
        const original = createModel({ ...initialState, url, lastFavicon: favicon });
        original.events.onDidChangeFavicon.fire({ favicon: undefined });
        original.events.onDidChangeLoadingState.fire({ loading: false, error });
        original.events.onDidNavigate.fire({
            url: failedUrl,
            title: '',
            canGoBack: true,
            canGoForward: false,
            certificateError: undefined
        });
        const failed = original.model.favicon;
        original.model.dispose();

        const recreated = createModel({ ...initialState, url: failedUrl, lastError: error });
        const recreatedFailed = recreated.model.favicon;
        recreated.events.onDidChangeLoadingState.fire({ loading: true });
        recreated.events.onDidChangeFavicon.fire({ favicon });
        recreated.events.onDidNavigate.fire({
            url,
            title: 'Original page',
            canGoBack: false,
            canGoForward: true,
            certificateError: undefined
        });
        recreated.events.onDidChangeLoadingState.fire({ loading: false });
        const recovered = recreated.model.favicon;
        recreated.model.dispose();

        const recreatedRecovered = createModel({ ...initialState, url, lastFavicon: favicon }).model.favicon;
        assert.deepStrictEqual(
            { failed, recreatedFailed, recovered, recreatedRecovered },
            { failed: undefined, recreatedFailed: undefined, recovered: favicon, recreatedRecovered: favicon }
        );
    });
});
