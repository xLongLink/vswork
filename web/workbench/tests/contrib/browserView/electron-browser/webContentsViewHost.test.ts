/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { $ } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    IBrowserViewCaptureScreenshotOptions,
    IBrowserViewDialog,
    IBrowserViewDialogResponse
} from '@vswork/platform/browserView/common/browserView.js';
import { ConfigurationTarget, IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IConfirmation, IConfirmationResult, IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestDialogService } from '@vswork/platform/tests/dialogs/common/testDialogService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockKeybindingService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';

import { IBrowserViewModel } from '../../../../src/contrib/browserView/common/browserView.js';
import { WebContentsViewHost } from '../../../../src/contrib/browserView/electron-browser/webContentsViewHost.js';

suite('WebContentsViewHost', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function createHost(
        configurationService: IConfigurationService = new TestConfigurationService(),
        dialogService: IDialogService = new TestDialogService()
    ): WebContentsViewHost {
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(ILogService, new NullLogService());
        instantiationService.stub(IKeybindingService, new MockKeybindingService());
        instantiationService.stub(IConfigurationService, configurationService);
        instantiationService.stub(IDialogService, dialogService);
        return store.add(instantiationService.createInstance(WebContentsViewHost, mainWindow, () => {}));
    }

    test('shows a canvas dialog only while its host is visible and ignores cancelled UI answers', async () => {
        const changes = store.add(new Emitter<IBrowserViewDialog | undefined>());
        const answered = new DeferredPromise<void>();
        const answers: { requestId: string; response: IBrowserViewDialogResponse }[] = [];
        const dialogs: { options: IConfirmation; result: DeferredPromise<IConfirmationResult> }[] = [];
        const service = new (class extends TestDialogService {
            override confirm(options: IConfirmation): Promise<IConfirmationResult> {
                const result = new DeferredPromise<IConfirmationResult>();
                dialogs.push({ options, result });
                return result.p;
            }
        })();
        const model = upcastPartial<IBrowserViewModel>({
            url: 'https://example.test',
            pendingDialog: {
                requestId: 'canvas-confirm',
                type: 'confirm',
                origin: 'https://example.test',
                message: 'Continue on the canvas?'
            },
            onDidChangeDialog: changes.event,
            onDidChangeVisibility: Event.None,
            onDidKeyCommand: Event.None,
            onDidNavigate: Event.None,
            onDidChangeLoadingState: Event.None,
            onWillDispose: Event.None,
            setVisible: async () => {},
            captureScreenshot: () => new Promise<VSBuffer>(() => {}),
            respondToDialog: async (requestId, response) => {
                answers.push({ requestId, response });
                await answered.complete();
            }
        });
        const host = createHost(undefined, service);
        host.setModel(model);
        const hiddenCount = dialogs.length;
        host.setVisible(true);
        changes.fire(model.pendingDialog);
        const visibleCount = dialogs.length;
        host.setVisible(false, true);
        const cancelledOnHide = dialogs[0].options.token?.isCancellationRequested;
        await dialogs[0].result.complete({ confirmed: false });
        host.setVisible(true);
        await dialogs[1].result.complete({ confirmed: true });
        await answered.p;
        host.setModel(undefined);
        changes.fire(model.pendingDialog);
        assert.deepStrictEqual(
            { hiddenCount, visibleCount, cancelledOnHide, shown: dialogs.length, answers },
            {
                hiddenCount: 0,
                visibleCount: 1,
                cancelledOnHide: true,
                shown: 2,
                answers: [{ requestId: 'canvas-confirm', response: { accept: true } }]
            }
        );
    });

    test('hides the page a frame after its container, unless the container itself is hidden', async () => {
        const calls: boolean[] = [];
        let visible = false;
        const model = upcastPartial<IBrowserViewModel>({
            url: 'https://example.test',
            error: undefined,
            screenshot: undefined,
            focused: false,
            get visible() {
                return visible;
            },
            onDidChangeVisibility: Event.None,
            onDidKeyCommand: Event.None,
            onDidChangeDialog: Event.None,
            onDidNavigate: Event.None,
            onDidChangeLoadingState: Event.None,
            onWillDispose: Event.None,
            setVisible: (value: boolean) =>
                asPromise(() => {
                    calls.push(value);
                    visible = value;
                }),
            // The host keeps the last screenshot as its placeholder; a pending capture keeps this test free of timers.
            captureScreenshot: () => new Promise<VSBuffer>(() => {})
        });
        const host = createHost();

        host.setModel(model);
        host.setVisible(true);
        host.setVisible(false);
        const beforeFrame = [...calls];
        await new Promise((resolve) => {
            mainWindow.requestAnimationFrame(resolve);
        });
        const afterFrame = [...calls];
        host.setVisible(true);
        host.setVisible(false, true);

        assert.deepStrictEqual(
            { beforeFrame, afterFrame, immediate: calls },
            { beforeFrame: [true], afterFrame: [true, false], immediate: [true, false, true, false] }
        );
    });

    test('hides the page at once when its container is hidden after a deferred hide in the same frame', async () => {
        const calls: boolean[] = [];
        let visible = false;
        const model = upcastPartial<IBrowserViewModel>({
            url: 'https://example.test',
            error: undefined,
            screenshot: undefined,
            focused: false,
            get visible() {
                return visible;
            },
            onDidChangeVisibility: Event.None,
            onDidKeyCommand: Event.None,
            onDidChangeDialog: Event.None,
            onDidNavigate: Event.None,
            onDidChangeLoadingState: Event.None,
            onWillDispose: Event.None,
            setVisible: (value: boolean) =>
                asPromise(() => {
                    calls.push(value);
                    visible = value;
                }),
            captureScreenshot: () => new Promise<VSBuffer>(() => {})
        });
        const host = createHost();

        host.setModel(model);
        host.setVisible(true);
        // A layout hides the page for the next frame, then its container is hidden in the same frame.
        host.setVisible(false);
        host.setVisible(false, true);
        const beforeFrame = [...calls];
        await new Promise((resolve) => {
            mainWindow.requestAnimationFrame(resolve);
        });

        assert.deepStrictEqual(
            { beforeFrame, visibleAfterFrame: visible },
            { beforeFrame: [true, false], visibleAfterFrame: false }
        );
    });

    test('dims the page for overlays only when the setting is enabled', async () => {
        const model = upcastPartial<IBrowserViewModel>({
            url: 'https://example.test',
            error: undefined,
            screenshot: undefined,
            focused: false,
            visible: true,
            onDidChangeVisibility: Event.None,
            onDidKeyCommand: Event.None,
            onDidChangeDialog: Event.None,
            onDidNavigate: Event.None,
            onDidChangeLoadingState: Event.None,
            onWillDispose: Event.None,
            setVisible: async () => {},
            captureScreenshot: () => new Promise<VSBuffer>(() => {})
        });
        const configurationService = new TestConfigurationService({ workbench: { browser: { dimOnOverlay: false } } });
        const host = createHost(configurationService);

        const place = (className: string) => {
            const element = mainWindow.document.createElement('div');
            element.className = className;
            element.style.cssText = 'position:fixed;left:0;top:0;width:100px;height:100px';
            mainWindow.document.body.appendChild(element);
            store.add({ dispose: () => element.remove() });
            return element;
        };
        const container = place('test-browser-container');
        host.onContainerCreated(container);
        host.setModel(model);
        host.setVisible(true);

        const menu = place('monaco-menu-container');
        host.layout();
        const disabled = host.pauseElement.classList.contains('visible');

        await configurationService.setUserConfiguration('workbench.browser.dimOnOverlay', true);
        configurationService.onDidChangeConfigurationEmitter.fire({
            source: ConfigurationTarget.USER,
            affectedKeys: new Set(['workbench.browser.dimOnOverlay']),
            change: { keys: [], overrides: [] },
            affectsConfiguration: () => true
        });
        const enabled = host.pauseElement.classList.contains('visible');

        menu.remove();
        host.layout();
        const cleared = host.pauseElement.classList.contains('visible');

        await configurationService.setUserConfiguration('workbench.browser.dimOnOverlay', false);
        place('notifications-center');
        host.layout();
        const notification =
            host.pauseElement.classList.contains('visible') && host.pauseElement.classList.contains('show-message');

        assert.deepStrictEqual(
            { disabled, enabled, cleared, notification },
            { disabled: false, enabled: true, cleared: false, notification: true }
        );
    });

    for (const [overlayClasses, paused] of [
        [['screenshot-tool-overlay'], false],
        [['monaco-dialog-modal-block'], true],
        [['screenshot-annotation-editor'], true],
        // Other overlays still pause the page while the screenshot tool's overlay covers it too.
        [['screenshot-tool-overlay', 'notification-toast-container'], true]
    ] as const) {
        test(`hides the page under ${overlayClasses.join(' and ')} ${paused ? 'and shows' : 'without showing'} that it is paused`, async () => {
            const calls: boolean[] = [];
            let visible = false;
            const model = upcastPartial<IBrowserViewModel>({
                url: 'https://example.test',
                error: undefined,
                screenshot: undefined,
                focused: false,
                get visible() {
                    return visible;
                },
                onDidChangeVisibility: Event.None,
                onDidKeyCommand: Event.None,
                onDidChangeDialog: Event.None,
                onDidNavigate: Event.None,
                onDidChangeLoadingState: Event.None,
                onWillDispose: Event.None,
                setVisible: (value: boolean) =>
                    asPromise(() => {
                        calls.push(value);
                        visible = value;
                    }),
                captureScreenshot: () => new Promise<VSBuffer>(() => {})
            });
            const host = createHost();
            const container = $('div');
            container.style.cssText = 'position: fixed; left: 0; top: 0; width: 100px; height: 100px;';
            // Each overlay is on top at the center of where it covers the page, which is where overlays are hit-tested.
            const overlays = overlayClasses.map((overlayClass, index) => {
                const overlay = $(`div.${overlayClass}`);
                overlay.style.cssText =
                    index === 0
                        ? 'position: fixed; inset: 0; z-index: 10000;'
                        : 'position: fixed; left: 60px; top: 60px; width: 40px; height: 40px; z-index: 10001;';
                return overlay;
            });
            mainWindow.document.body.appendChild(container);
            store.add(
                toDisposable(() => {
                    container.remove();
                    overlays.forEach((overlay) => overlay.remove());
                })
            );
            host.onContainerCreated(container);
            host.setModel(model);
            host.setVisible(true);

            mainWindow.document.body.append(...overlays);
            for (let frame = 0; frame < 2; frame++) {
                await new Promise((resolve) => {
                    mainWindow.requestAnimationFrame(resolve);
                });
            }

            assert.deepStrictEqual(
                { calls, paused: host.pauseElement.classList.contains('visible') },
                { calls: [true, false], paused }
            );
        });
    }

    test('requests DevTools in the placeholder screenshot', () => {
        const requests: (IBrowserViewCaptureScreenshotOptions | undefined)[] = [];
        const model = upcastPartial<IBrowserViewModel>({
            url: 'https://example.test',
            error: undefined,
            screenshot: undefined,
            focused: false,
            visible: true,
            onDidChangeVisibility: Event.None,
            onDidKeyCommand: Event.None,
            onDidChangeDialog: Event.None,
            onDidNavigate: Event.None,
            onDidChangeLoadingState: Event.None,
            onWillDispose: Event.None,
            setVisible: async () => {},
            captureScreenshot: (options?: IBrowserViewCaptureScreenshotOptions) => {
                requests.push(options);
                return new Promise<VSBuffer>(() => {});
            }
        });
        const host = createHost();

        host.setModel(model);

        assert.deepStrictEqual(
            {
                captured: requests.length > 0,
                allIncludeDevTools: requests.every((options) => options?.includeDevTools)
            },
            { captured: true, allIncludeDevTools: true }
        );
    });
});
