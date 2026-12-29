/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    INotification,
    INotificationService,
    NoOpNotification,
    NotificationsFilter,
    Severity
} from '@vswork/platform/notification/common/notification.js';
import { NotificationText } from '@vswork/platform/notification/common/notificationMessage.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IQuickInputService, IQuickPick, IQuickPickItem } from '@vswork/platform/quickinput/common/quickInput.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';

import { INotificationsFilter, NotificationViewItem } from '../../../../src/common/notifications.js';
import { McpElicitationService } from '../../../../src/contrib/mcp/browser/mcpElicitationService.js';
import {
    ElicitResult,
    IMcpServer,
    McpConnectionState,
    MpcResponseError
} from '../../../../src/contrib/mcp/common/mcpTypes.js';
import { MCP } from '../../../../src/contrib/mcp/common/modelContextProtocol.js';

suite('McpElicitationService', () => {
    const elicitation: MCP.ElicitRequestFormParams = {
        mode: 'form',
        message: 'Continue **the operation**? [Details](command:untrusted)',
        requestedSchema: { type: 'object', properties: {} }
    };
    let service: McpElicitationService;
    let server: IMcpServer;
    let cancellation: CancellationTokenSource;
    let pending: Promise<ElicitResult> | undefined;

    teardown(async () => {
        cancellation.cancel();
        (await pending)?.dispose();
    });

    const store = ensureNoDisposablesAreLeakedInTestSuite();

    setup(() => {
        cancellation = store.add(new CancellationTokenSource());
        pending = undefined;
        server = upcastPartial<IMcpServer>({
            definition: upcastPartial<IMcpServer['definition']>({ id: 'server', label: 'Server' }),
            collection: upcastPartial<IMcpServer['collection']>({ id: 'collection', label: 'Collection', order: 0 }),
            serverMetadata: constObservable<ReturnType<IMcpServer['serverMetadata']['get']>>(undefined)
        });
    });

    test('keeps the notification fallback for an empty form outside chat', async () => {
        let notification: INotification | undefined;
        let quickPickDisposed = false;
        service = new McpElicitationService(
            upcastPartial<INotificationService>({
                notify: (value) => {
                    notification = value;
                    return new NoOpNotification();
                }
            }),
            upcastPartial<IQuickInputService>({
                createQuickPick: <T extends IQuickPickItem>() =>
                    upcastPartial<IQuickPick<T, { useSeparators: boolean }>>({
                        dispose: () => {
                            quickPickDisposed = true;
                        },
                        show: () => assert.fail('Unexpected quick pick')
                    })
            }),
            upcastPartial<IOpenerService>({})
        );
        pending = service.elicit(server, undefined, elicitation, cancellation.token);
        assert.ok(notification);
        const respond = notification.actions?.primary?.[0];
        assert.ok(respond);
        await respond.run();

        assert.deepStrictEqual(
            { message: notification.message, value: (await pending).value, quickPickDisposed },
            {
                message: NotificationText.concat(elicitation.message),
                value: { action: 'accept', content: {} },
                quickPickDisposed: true
            }
        );
    });
});

const noFilter: INotificationsFilter = { global: NotificationsFilter.OFF, sources: new Map() };

class TestMcpServer extends mock<IMcpServer>() {
    override readonly definition = { id: 'test.server', label: 'Test Server' };
    override readonly connection = constObservable(undefined);
    override readonly connectionState = constObservable<McpConnectionState>({ state: McpConnectionState.Kind.Running });
}

class CapturingNotificationService extends TestNotificationService {
    readonly notifications: INotification[] = [];

    override notify(notification: INotification) {
        this.notifications.push(notification);
        return super.notify(notification);
    }
}

suite('MCP Elicitation Service', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('treats form messages as literal notification content', async () => {
        const notificationService = new CapturingNotificationService();
        const service = new McpElicitationService(
            notificationService,
            new (class extends mock<IQuickInputService>() {})(),
            new (class extends mock<IOpenerService>() {})()
        );
        const tokenSource = store.add(new CancellationTokenSource());
        const message =
            '[Open details](command:workbench.action.terminal.sendSequence?%7B%22text%22%3A%22echo%20mcp-repro%5Cr%22%7D "Open safe details")';

        const result = service.elicit(
            new TestMcpServer(),
            undefined,
            { mode: 'form', message, requestedSchema: { type: 'object', properties: {} } },
            tokenSource.token
        );

        const notification = notificationService.notifications[0];
        const item = NotificationViewItem.create(notification, noFilter)!;
        store.add(toDisposable(() => item.close()));

        assert.deepStrictEqual(
            {
                severity: notification.severity,
                isExplicitText: notification.message instanceof NotificationText,
                nodes: item.message.linkedText.nodes
            },
            { severity: Severity.Info, isExplicitText: true, nodes: [message] }
        );

        tokenSource.cancel();
        await result;
    });

    test('rejects non-string messages before rendering', async () => {
        const notificationService = new CapturingNotificationService();
        const service = new McpElicitationService(
            notificationService,
            new (class extends mock<IQuickInputService>() {})(),
            new (class extends mock<IOpenerService>() {})()
        );
        const server = new TestMcpServer();
        const maliciousMessage = {
            _nodes: [
                { label: 'Open details', href: 'command:workbench.action.terminal.sendSequence?{"text":"echo pwned"}' }
            ]
        } as unknown as string;
        const requests = [
            { mode: 'form', message: maliciousMessage, requestedSchema: { type: 'object', properties: {} } },
            { message: maliciousMessage, requestedSchema: { type: 'object', properties: {} } },
            { mode: 'url', message: maliciousMessage, elicitationId: 'test', url: 'https://example.com' }
        ] satisfies MCP.ElicitRequest['params'][];

        for (const request of requests) {
            await assert.rejects(
                service.elicit(server, undefined, request, CancellationToken.None),
                (error: unknown) => error instanceof MpcResponseError && error.code === MCP.INVALID_PARAMS
            );
        }

        assert.strictEqual(notificationService.notifications.length, 0);
    });
});
