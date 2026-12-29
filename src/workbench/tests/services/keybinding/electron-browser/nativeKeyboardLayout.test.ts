/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { StandardKeyboardEvent } from '@vswork/core/browser/keyboardEvent.js';
import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { isWindows } from '@vswork/core/common/platform.js';
import { IChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IMainProcessService } from '@vswork/platform/ipc/common/mainProcessService.js';
import {
    ILinuxKeyboardLayoutInfo,
    ILinuxKeyboardMapping
} from '@vswork/platform/keyboardLayout/common/keyboardLayout.js';
import { IKeyboardLayoutData } from '@vswork/platform/keyboardLayout/common/keyboardLayoutService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';

import { KeyboardLayoutService } from '../../../../src/services/keybinding/electron-browser/nativeKeyboardLayout.js';
import { NativeKeyboardLayoutService } from '../../../../src/services/keybinding/electron-browser/nativeKeyboardLayoutService.js';

// The Windows keyboard mapper resolves key presses by key code, and only Linux provides the layouts
(isWindows ? suite.skip : suite)('KeyboardLayoutService (native)', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('resolves a key press with the layout that produced it', async () => {
        const key = (value: string, withShift: string) => ({
            value,
            withShift,
            withAltGr: value,
            withShiftAltGr: withShift
        });
        const us: ILinuxKeyboardMapping = { Slash: key('/', '?'), Period: key('.', '>') };
        const ru: ILinuxKeyboardMapping = { Slash: key('.', ','), Period: key('ю', 'Ю') };
        const info = (group: number, layout: string): ILinuxKeyboardLayoutInfo => ({
            model: 'pc105',
            group,
            layout,
            variant: '',
            options: '',
            rules: 'evdev'
        });
        // As in microsoft/vscode#327045: XWayland's layout is still Russian while English is active
        const data: IKeyboardLayoutData = {
            keyboardLayoutInfo: info(1, 'us'),
            keyboardMapping: ru,
            keyboardLayouts: [
                { keyboardLayoutInfo: info(0, 'us,ru'), keyboardMapping: us },
                { keyboardLayoutInfo: info(1, 'us,ru'), keyboardMapping: ru }
            ]
        };
        const channel = new (class extends mock<IChannel>() {
            override call<T>(): Promise<T> {
                return asPromise(() => {
                    return data as T;
                });
            }
            override listen<T>(): Event<T> {
                return Event.None;
            }
        })();
        const mainProcessService = new (class extends mock<IMainProcessService>() {
            override getChannel(): IChannel {
                return channel;
            }
        })();
        const nativeKeyboardLayoutService = store.add(new NativeKeyboardLayoutService(mainProcessService));
        await nativeKeyboardLayoutService.initialize();
        const keyboardLayoutService = store.add(
            new KeyboardLayoutService(nativeKeyboardLayoutService, new TestConfigurationService())
        );
        let changes = 0;
        store.add(keyboardLayoutService.onDidChangeKeyboardLayout(() => changes++));

        const pressCtrlSlash = (key: string) => {
            const keyboardEvent = new StandardKeyboardEvent(
                new KeyboardEvent('keydown', { code: 'Slash', key, ctrlKey: true })
            );
            const switched = keyboardLayoutService.validateCurrentKeyboardMapping(keyboardEvent);
            return {
                switched,
                label: keyboardLayoutService
                    .getKeyboardMapper()
                    .resolveKeyboardEvent(keyboardEvent)
                    .getUserSettingsLabel()
            };
        };

        assert.deepStrictEqual(
            {
                inRussian: pressCtrlSlash('.'),
                inEnglish: pressCtrlSlash('/'),
                inEnglishAgain: pressCtrlSlash('/'),
                changes,
                layout: keyboardLayoutService.getCurrentKeyboardLayout()
            },
            {
                // In Russian, the Slash key types `.`: Ctrl+Slash is Ctrl+., which runs Quick Fix
                inRussian: { switched: false, label: 'ctrl+[Slash]' },
                inEnglish: { switched: true, label: 'ctrl+/' },
                inEnglishAgain: { switched: false, label: 'ctrl+/' },
                changes: 1,
                layout: info(0, 'us,ru')
            }
        );
    });
});
