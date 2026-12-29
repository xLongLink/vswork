/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { $ } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { registerTestIframe } from '@vswork/core/tests/browser/testWindow.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { ChatWindowBlurListener } from '../../../../../src/contrib/chat/browser/widget/chatWindowBlurListener.js';

suite('ChatWindowBlurListener', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('follows a chat that renders detached into the window that it shows in, and listens to that window only', () => {
        const store = disposables.add(new DisposableStore());
        // The other window of a chat, such as a chat window.
        const frame = mainWindow.document.body.appendChild($<HTMLIFrameElement>('iframe'));
        store.add(toDisposable(() => frame.remove()));
        store.add(registerTestIframe(frame));
        const otherWindow = frame.contentWindow!;
        const blurs: string[] = [];
        const blur = (name: string, targetWindow: Window) => {
            blurs.push(name);
            targetWindow.dispatchEvent(new FocusEvent('blur'));
        };

        // The chat renders before its view attaches, as the view of an editor does.
        const chat = $('.interactive-session');
        const listener = store.add(new ChatWindowBlurListener(chat, () => blurs.push('updated')));
        blur('main', mainWindow);
        otherWindow.document.body.appendChild(chat);
        listener.update();
        blur('main', mainWindow);
        blur('other', otherWindow);
        listener.dispose();
        blur('other', otherWindow);

        assert.deepStrictEqual(blurs, ['main', 'updated', 'main', 'other', 'updated', 'other']);
    });
});
