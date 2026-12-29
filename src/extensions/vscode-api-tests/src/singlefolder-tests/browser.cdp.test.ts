/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as path from 'path';

import * as vscode from 'vscode';
import { window, workspace } from 'vscode';

import { assertNoRpc, closeAllEditors, isRecord } from '../utils';

/**
 * We only care about target-lifecycle and browser-level events.
 */
const CAPTURED_DOMAINS = ['Browser', 'Target'];

(vscode.env.uiKind === vscode.UIKind.Web ? suite.skip : suite)('vscode API - browser CDP', () => {
    teardown(async function () {
        assertNoRpc();
        await closeAllEditors();
    });

    // #region Helpers

    type CdpLog = {
        direction: 'send' | 'recv' | 'resp';
        method?: string;
        params?: unknown;
        result?: unknown;
        sessionId?: unknown;
    };

    /**
     * Creates a CDP harness that records all Browser.* / Target.* traffic.
     */
    function createHarness(session: vscode.BrowserCDPSession) {
        const log: CdpLog[] = [];
        let nextId = 1;
        const pending = new Map<
            number,
            { resolve: (v: unknown) => void; reject: (e: Error) => void; method: string }
        >();

        session.onDidReceiveMessage((msg: unknown) => {
            if (!isRecord(msg)) return;
            // Record events (no id) whose method is in a captured domain
            if (!msg.id && typeof msg.method === 'string') {
                const domain = msg.method.split('.')[0];
                if (CAPTURED_DOMAINS.includes(domain)) {
                    log.push({ direction: 'recv', method: msg.method, params: msg.params, sessionId: msg.sessionId });
                }
            }
            // Resolve pending requests
            if (typeof msg.id === 'number' && pending.has(msg.id)) {
                const entry = pending.get(msg.id)!;
                pending.delete(msg.id);
                if (msg.error) {
                    entry.reject(
                        new Error(
                            isRecord(msg.error)
                                ? `CDP error ${String(msg.error.code)}: ${String(msg.error.message)}`
                                : 'Invalid CDP error'
                        )
                    );
                } else {
                    const domain = entry.method.split('.')[0];
                    if (CAPTURED_DOMAINS.includes(domain)) {
                        log.push({ direction: 'resp', method: entry.method, result: msg.result });
                    }
                    entry.resolve(msg.result);
                }
            }
        });

        async function cdpSend(
            method: string,
            params: object = {},
            sessionId?: string
        ): Promise<Record<string, unknown>> {
            const id = nextId++;
            // Record the outgoing command
            const domain = method.split('.')[0];
            if (CAPTURED_DOMAINS.includes(domain)) {
                log.push({
                    direction: 'send',
                    method,
                    params: Object.keys(params).length ? params : undefined,
                    sessionId
                });
            }

            const response = new Promise<unknown>((resolve, reject) => {
                pending.set(id, { resolve, reject, method });
            });
            await session.sendMessage({ id, method, params, sessionId });
            const result = await response;
            assert.ok(isRecord(result), `Invalid response for ${method}`);
            return result;
        }

        function waitForEvent(
            predicate: (msg: Record<string, unknown>, params: Record<string, unknown>) => boolean,
            timeoutMs = 15_000
        ): Promise<Record<string, unknown>> {
            return new Promise<Record<string, unknown>>((resolve, reject) => {
                const timeout = setTimeout(() => {
                    disposable.dispose();
                    reject(new Error('Timed out waiting for CDP event'));
                }, timeoutMs);
                const disposable = session.onDidReceiveMessage((msg: unknown) => {
                    if (isRecord(msg) && isRecord(msg.params) && predicate(msg, msg.params)) {
                        clearTimeout(timeout);
                        disposable.dispose();
                        resolve(msg.params);
                    }
                });
            });
        }

        return { log, cdpSend, waitForEvent };
    }

    /**
     * Normalize a log for snapshot comparison. Replaces volatile IDs with
     * stable placeholders and strips file-system-specific paths.
     */
    function normalizeLog(log: CdpLog[], workspaceRoot: string): CdpLog[] {
        const targetIds: { [original: string]: string } = {};
        const idCounters: { [domain: string]: number } = {};

        function replaceId(domain: string, id: unknown): string {
            assert.ok(typeof id === 'string');
            const key = `${domain}-${id}`;
            if (!targetIds[key]) {
                if (!idCounters[domain]) {
                    idCounters[domain] = 0;
                }
                targetIds[key] = `<${domain}-${idCounters[domain]++}>`;
            }
            return targetIds[key];
        }

        const normalized = log.map((entry) => ({ ...entry }));

        function normalizeValue(obj: unknown): unknown {
            if (obj === null || obj === undefined) {
                return obj;
            }
            if (typeof obj === 'string') {
                // Replace file:// URIs with <omitted>/basename (must run before workspace root replacement)
                let result = obj.replace(/file:\/\/\/[^\s"')}\]]+/g, (match) => {
                    const basename = decodeURIComponent(match.split('/').pop() || match);
                    return `<omitted>/${basename}`;
                });
                // Replace workspace root in remaining paths (handles both raw and URI-encoded forms)
                const normalizedRoot = workspaceRoot.replace(/\\/g, '/');
                const encodedRoot = encodeURI(normalizedRoot).replace(/%5C/gi, '/');
                result = result.split(encodedRoot).join('<workspace>');
                result = result.split(normalizedRoot).join('<workspace>');
                result = result.split(workspaceRoot).join('<workspace>');
                return result;
            }
            if (Array.isArray(obj)) {
                return obj.map(normalizeValue);
            }
            if (isRecord(obj)) {
                const out: Record<string, unknown> = {};
                for (const [key, value] of Object.entries(obj)) {
                    if (value === undefined) continue;
                    if (key === 'targetId' || key === 'openerId' || key === 'parentId') {
                        out[key] = replaceId('target', value);
                    } else if (key === 'parentFrameId') {
                        out[key] = replaceId('frame', value);
                    } else if (key === 'sessionId') {
                        out[key] = replaceId('session', value);
                    } else if (key === 'browserContextId') {
                        out[key] = replaceId('context', value);
                    } else if (key === 'vscodeBrowserViewId') {
                        out[key] = replaceId('browser-view', value);
                    } else if (key === 'title' && obj.type === 'browser') {
                        out[key] = '<browser-title>';
                    } else if ((key === 'title' || key === 'url') && (value === '' || value === 'about:blank')) {
                        // On Linux, '' can show up instead of 'about:blank'. So normalize both to '<blank>'.
                        out[key] = '<blank>';
                    } else if (key === 'ts') {
                        // Skip timestamps
                        continue;
                    } else {
                        out[key] = normalizeValue(value);
                    }
                }
                return out;
            }
            return obj;
        }

        for (const entry of normalized) {
            if (entry.params === undefined) delete entry.params;
            if (entry.sessionId === undefined) delete entry.sessionId;
            if (entry.sessionId) {
                entry.sessionId = replaceId('session', entry.sessionId);
            }
            if (entry.params) {
                entry.params = normalizeValue(entry.params);
            }
            if (entry.result) {
                entry.result = normalizeValue(entry.result);
            }
        }

        return normalized;
    }

    // #endregion

    (vscode.env.remoteName ? test.skip : test)('only accepts page targets for view operations', async function () {
        this.timeout(30_000);

        const tab = await window.openBrowserTab('');
        const session = await tab.startCDPSession();
        const { cdpSend, waitForEvent } = createHarness(session);
        try {
            const { targetInfos } = await cdpSend('Target.getTargets');
            assert.ok(Array.isArray(targetInfos));
            const pageTarget: unknown = targetInfos.find(
                (target: unknown) => isRecord(target) && target.type === 'page'
            );
            assert.ok(isRecord(pageTarget) && typeof pageTarget.targetId === 'string');
            const { sessionId } = await cdpSend('Target.attachToTarget', {
                targetId: pageTarget.targetId,
                flatten: true
            });
            assert.ok(typeof sessionId === 'string' && sessionId);
            await cdpSend(
                'Target.setAutoAttach',
                { autoAttach: true, flatten: true, waitForDebuggerOnStart: false },
                sessionId
            );
            const workerAttached = waitForEvent(
                (msg, params) =>
                    msg.method === 'Target.attachedToTarget' &&
                    isRecord(params.targetInfo) &&
                    params.targetInfo.type === 'worker'
            );
            const pageUrl = vscode.Uri.file(path.join(workspace.rootPath!, 'index.html')).toString();
            await cdpSend('Page.navigate', { url: pageUrl }, sessionId);
            const { targetInfo } = await workerAttached;
            assert.ok(isRecord(targetInfo) && typeof targetInfo.targetId === 'string');
            const workerId = targetInfo.targetId;

            assert.deepStrictEqual(await cdpSend('Target.closeTarget', { targetId: workerId }), { success: false });
            await assert.rejects(
                cdpSend('Target.activateTarget', { targetId: workerId }),
                /Can only activate BrowserView page targets/
            );
            await assert.rejects(
                cdpSend('Browser.getWindowForTarget', { targetId: workerId }),
                /Can only get window for BrowserView page targets/
            );

            const result = await cdpSend(
                'Runtime.evaluate',
                { expression: 'sendMessage("page still open")', awaitPromise: true, returnByValue: true },
                sessionId
            );
            assert.ok(isRecord(result.result));
            assert.strictEqual(result.result.value, 'page still open');
            await cdpSend('Target.closeTarget', { targetId: pageTarget.targetId });
        } finally {
            await session.close();
        }
    });

    // Loads `file:///<workspaceFolder>/index.html`. Skipped in remote
    // workspaces: the workspace folder is a `vscode-remote://` URI so it
    // isn't added to the local `file://` trust allowlist, and the harness
    // would be rejected with 403 before the worker is ever attached.
    (vscode.env.remoteName ? test.skip : test)('CDP debugging golden scenario', async function () {
        this.timeout(30_000);

        const workspaceRoot = workspace.rootPath!;
        assert.ok(workspaceRoot, 'workspace root must be available');

        const pageUrl = vscode.Uri.file(path.join(workspaceRoot, 'index.html')).toString();

        // 1. Open a browser tab with an empty URL
        const tab = await window.openBrowserTab('');
        const session = await tab.startCDPSession();
        const { log, cdpSend, waitForEvent } = createHarness(session);

        // 2. Attach to the browser target (mirrors BrowserTargetManager.connect)
        const browserAttach = await cdpSend('Target.attachToBrowserTarget');
        assert.ok(
            typeof browserAttach.sessionId === 'string' && browserAttach.sessionId,
            'should get a browser session'
        );
        const browserSessionId = browserAttach.sessionId;

        // 3. Discover targets and find the page (mirrors waitForMainTarget)
        const pageCreated = waitForEvent(
            (msg, params) =>
                msg.method === 'Target.targetCreated' &&
                isRecord(params.targetInfo) &&
                params.targetInfo.type === 'page'
        );
        await cdpSend('Target.setDiscoverTargets', { discover: true }, browserSessionId);
        const pageTarget = (await pageCreated).targetInfo;
        assert.ok(isRecord(pageTarget) && typeof pageTarget.targetId === 'string');

        // 4. Attach to the page target (mirrors attachToTarget in waitForMainTarget)
        const pageAttach = await cdpSend(
            'Target.attachToTarget',
            { targetId: pageTarget.targetId, flatten: true },
            browserSessionId
        );
        assert.ok(typeof pageAttach.sessionId === 'string' && pageAttach.sessionId, 'should get a page session');
        const pageSessionId = pageAttach.sessionId;

        // 5. Enable auto-attach on the page session with waitForDebuggerOnStart
        //    (mirrors BrowserTargetManager.attachedToTarget)
        await cdpSend(
            'Target.setAutoAttach',
            { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
            pageSessionId
        );

        // 6. Set up listener for worker auto-attach before navigating
        const workerAttached = waitForEvent(
            (msg, params) =>
                msg.method === 'Target.attachedToTarget' &&
                isRecord(params.targetInfo) &&
                params.targetInfo.type === 'worker' &&
                msg.sessionId === pageSessionId
        );

        // 7. Navigate to the test page (mirrors finishLaunch -> Page.navigate)
        await cdpSend('Page.navigate', { url: pageUrl }, pageSessionId);

        // 8. Wait for the worker to be auto-attached
        const workerEvent = await workerAttached;
        assert.ok(isRecord(workerEvent.targetInfo));
        assert.strictEqual(workerEvent.targetInfo.type, 'worker');
        assert.strictEqual(workerEvent.waitingForDebugger, true);
        const workerSessionId = workerEvent.sessionId;
        assert.ok(typeof workerSessionId === 'string' && workerSessionId);

        // 9. Resume the worker (mirrors js-debug's runIfWaitingForDebugger)
        await cdpSend('Runtime.runIfWaitingForDebugger', {}, workerSessionId);

        // 10. Evaluate a script on the page that sends a message to the worker and gets the echo
        const evalResult = await cdpSend(
            'Runtime.evaluate',
            { expression: 'sendMessage("hello from test")', awaitPromise: true, returnByValue: true },
            pageSessionId
        );
        assert.ok(isRecord(evalResult.result));
        assert.strictEqual(evalResult.result.value, 'hello from test');

        // 11. Close the page target (mirrors closeBrowser -> closeTarget)
        const detached = waitForEvent(
            (msg, params) => msg.method === 'Target.detachedFromTarget' && params.sessionId === pageAttach.sessionId
        );
        const destroyed = waitForEvent(
            (msg, params) => msg.method === 'Target.targetDestroyed' && params.targetId === pageTarget.targetId
        );

        await cdpSend('Target.closeTarget', { targetId: pageTarget.targetId }, browserSessionId);

        await detached;
        await destroyed;

        // 12. Normalize and compare to snapshot
        const actual = normalizeLog(log, workspaceRoot);

        const expected: CdpLog[] = [
            { direction: 'send', method: 'Target.attachToBrowserTarget' },
            {
                direction: 'recv',
                method: 'Target.attachedToTarget',
                params: {
                    sessionId: '<session-0>',
                    targetInfo: {
                        targetId: '<target-0>',
                        type: 'browser',
                        title: '<browser-title>',
                        url: '<blank>',
                        attached: true,
                        canAccessOpener: false
                    },
                    waitingForDebugger: false
                }
            },
            { direction: 'resp', method: 'Target.attachToBrowserTarget', result: { sessionId: '<session-0>' } },
            {
                direction: 'send',
                method: 'Target.setDiscoverTargets',
                params: { discover: true },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.targetCreated',
                params: {
                    targetInfo: {
                        attached: false,
                        browserContextId: '<context-0>',
                        canAccessOpener: false,
                        targetId: '<target-1>',
                        title: '<blank>',
                        type: 'page',
                        url: '<blank>',
                        vscodeBrowserViewId: '<browser-view-0>'
                    }
                },
                sessionId: '<session-0>'
            },
            { direction: 'resp', method: 'Target.setDiscoverTargets', result: {} },
            {
                direction: 'send',
                method: 'Target.attachToTarget',
                params: { targetId: '<target-1>', flatten: true },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.targetInfoChanged',
                params: {
                    targetInfo: {
                        attached: false,
                        browserContextId: '<context-0>',
                        canAccessOpener: false,
                        targetId: '<target-1>',
                        title: '<blank>',
                        type: 'page',
                        url: '<blank>',
                        vscodeBrowserViewId: '<browser-view-0>'
                    }
                },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.attachedToTarget',
                params: {
                    sessionId: '<session-1>',
                    targetInfo: {
                        attached: true,
                        browserContextId: '<context-0>',
                        canAccessOpener: false,
                        targetId: '<target-1>',
                        title: '<blank>',
                        type: 'page',
                        url: '<blank>',
                        vscodeBrowserViewId: '<browser-view-0>'
                    },
                    waitingForDebugger: false
                },
                sessionId: '<session-0>'
            },
            { direction: 'resp', method: 'Target.attachToTarget', result: { sessionId: '<session-1>' } },
            {
                direction: 'send',
                method: 'Target.setAutoAttach',
                params: { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
                sessionId: '<session-1>'
            },
            { direction: 'resp', method: 'Target.setAutoAttach', result: {} },
            {
                direction: 'recv',
                method: 'Target.targetInfoChanged',
                params: {
                    targetInfo: {
                        attached: true,
                        browserContextId: '<context-0>',
                        canAccessOpener: false,
                        targetId: '<target-1>',
                        title: 'index.html',
                        type: 'page',
                        url: '<omitted>/index.html',
                        vscodeBrowserViewId: '<browser-view-0>'
                    }
                },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.targetCreated',
                params: {
                    targetInfo: {
                        attached: false,
                        browserContextId: '<context-0>',
                        canAccessOpener: false,
                        parentFrameId: '<frame-0>',
                        parentId: '<target-1>',
                        targetId: '<target-2>',
                        title: '<omitted>/worker.js',
                        type: 'worker',
                        url: '<omitted>/worker.js',
                        vscodeBrowserViewId: '<browser-view-0>'
                    }
                },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.targetInfoChanged',
                params: {
                    targetInfo: {
                        attached: false,
                        browserContextId: '<context-0>',
                        canAccessOpener: false,
                        parentFrameId: '<frame-0>',
                        parentId: '<target-1>',
                        targetId: '<target-2>',
                        title: '<omitted>/worker.js',
                        type: 'worker',
                        url: '<omitted>/worker.js',
                        vscodeBrowserViewId: '<browser-view-0>'
                    }
                },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.attachedToTarget',
                params: {
                    sessionId: '<session-2>',
                    targetInfo: {
                        attached: true,
                        browserContextId: '<context-0>',
                        canAccessOpener: false,
                        parentFrameId: '<frame-0>',
                        parentId: '<target-1>',
                        targetId: '<target-2>',
                        title: '<omitted>/worker.js',
                        type: 'worker',
                        url: '<omitted>/worker.js',
                        vscodeBrowserViewId: '<browser-view-0>'
                    },
                    waitingForDebugger: true
                },
                sessionId: '<session-1>'
            },
            {
                direction: 'send',
                method: 'Target.closeTarget',
                params: { targetId: '<target-1>' },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.targetInfoChanged',
                params: {
                    targetInfo: {
                        attached: false,
                        browserContextId: '<context-0>',
                        canAccessOpener: false,
                        parentFrameId: '<frame-0>',
                        parentId: '<target-1>',
                        targetId: '<target-2>',
                        title: '<omitted>/worker.js',
                        type: 'worker',
                        url: '<omitted>/worker.js',
                        vscodeBrowserViewId: '<browser-view-0>'
                    }
                },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.detachedFromTarget',
                params: { sessionId: '<session-2>', targetId: '<target-2>' },
                sessionId: '<session-1>'
            },
            {
                direction: 'recv',
                method: 'Target.targetDestroyed',
                params: { targetId: '<target-2>' },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.targetInfoChanged',
                params: {
                    targetInfo: {
                        attached: false,
                        browserContextId: '<context-0>',
                        canAccessOpener: false,
                        targetId: '<target-1>',
                        title: 'index.html',
                        type: 'page',
                        url: '<omitted>/index.html',
                        vscodeBrowserViewId: '<browser-view-0>'
                    }
                },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.detachedFromTarget',
                params: { sessionId: '<session-1>', targetId: '<target-1>' },
                sessionId: '<session-0>'
            },
            {
                direction: 'recv',
                method: 'Target.targetDestroyed',
                params: { targetId: '<target-1>' },
                sessionId: '<session-0>'
            },
            { direction: 'resp', method: 'Target.closeTarget', result: { success: true } }
        ];
        assert.deepStrictEqual(actual, expected);

        // Tab should have been closed
        assert.equal(window.browserTabs.length, 0);
    });
});
