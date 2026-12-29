/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { isIMenuItem, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IOpenURLOptions, IURLService } from '@vswork/platform/url/common/url.js';
import { Menus } from '@vswork/workbench/contrib/sessions/browser/menus.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { IExtensionService } from '@vswork/workbench/services/extensions/common/extensions.js';
import { ISession, ISessionWorkspace } from '@vswork/workbench/services/sessions/common/session.js';
import '../../../../src/contrib/github/browser/issueActions.js';
import {
    ITestSessionWithChat,
    stubSessionHostsFromSessionsService
} from '@vswork/workbench/tests/contrib/sessions/browser/sessionHostTestUtils.js';

function createSessionWithIssue(
    issueUri: URI,
    issues?: readonly { readonly owner: string; readonly repo: string; readonly number: number; readonly uri: URI }[]
): ISession {
    const workspaceUri = URI.from({ scheme: 'test', path: '/workspace' });
    const workspace: ISessionWorkspace = {
        uri: workspaceUri,
        label: 'workspace',
        icon: Codicon.folder,
        folders: [
            {
                root: workspaceUri,
                workingDirectory: workspaceUri,
                name: 'workspace',
                description: undefined,
                gitRepository: {
                    uri: workspaceUri,
                    workTreeUri: undefined,
                    baseBranchName: undefined,
                    gitHubInfo: constObservable({
                        owner: 'owner',
                        repo: 'repo',
                        issues: issues ?? [{ owner: 'owner', repo: 'repo', number: 7, uri: issueUri }]
                    })
                }
            }
        ],
        requiresWorkspaceTrust: false,
        isVirtualWorkspace: false
    };
    return new (class extends mock<ISession>() {
        override readonly workspace = constObservable<ISessionWorkspace | undefined>(workspace);
    })();
}

class TestURLService extends mock<IURLService>() {
    readonly opened: { readonly uri: URI; readonly options: IOpenURLOptions | undefined }[] = [];

    override create(options?: Partial<UriComponents>): URI {
        return URI.from({ scheme: 'code-oss', ...options });
    }

    override open(uri: URI, options?: IOpenURLOptions): Promise<boolean> {
        return asPromise(() => {
            this.opened.push({ uri, options });
            return true;
        });
    }
}

class TestOpenerService extends mock<IOpenerService>() {
    readonly opened: { readonly resource: URI; readonly openExternal: boolean | undefined }[] = [];

    override open(resource: URI, options?: { readonly openExternal?: boolean }): Promise<boolean> {
        return asPromise(() => {
            this.opened.push({ resource, openExternal: options?.openExternal });
            return true;
        });
    }
}

suite('Issue Actions', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('Open Issue is not contributed to the activity bar', () => {
        const items = MenuRegistry.getMenuItems(Menus.SessionActivityBar)
            .filter(isIMenuItem)
            .filter((item) => item.command.id === 'workbench.agentSessions.action.openIssue');
        assert.deepStrictEqual(items, []);
    });

    test('Open Issue falls back to the active session without an explicit target', async () => {
        const issueUri = URI.parse('https://github.com/owner/repo/issues/7');
        const session = createSessionWithIssue(issueUri);
        const instantiationService = new TestInstantiationService();
        const openerService = new TestOpenerService();
        instantiationService.stub(IOpenerService, openerService);
        instantiationService.stub(IURLService, new TestURLService());
        instantiationService.stub(
            IExtensionService,
            new (class extends mock<IExtensionService>() {
                override getExtension(): Promise<IExtensionDescription | undefined> {
                    return Promise.resolve(undefined);
                }
            })()
        );
        instantiationService.stub(
            ISessionsService,
            new (class extends mock<ISessionsService>() {
                readonly activeSession = constObservable(
                    upcastPartial<ITestSessionWithChat>({ workspace: session.workspace })
                );
            })()
        );
        stubSessionHostsFromSessionsService(instantiationService);

        await instantiationService.invokeFunction((accessor) =>
            CommandsRegistry.getCommand('workbench.agentSessions.action.openIssue')!.handler(accessor)
        );

        assert.deepStrictEqual(openerService.opened, [{ resource: issueUri, openExternal: true }]);
    });

    test('Open Issue opens externally when the GitHub Pull Requests extension is unavailable', async () => {
        const issueUri = URI.parse('https://github.com/owner/repo/issues/7');
        const session = createSessionWithIssue(issueUri);
        const instantiationService = new TestInstantiationService();
        const urlService = new TestURLService();
        const openerService = new TestOpenerService();
        instantiationService.stub(
            IExtensionService,
            new (class extends mock<IExtensionService>() {
                override getExtension(): Promise<IExtensionDescription | undefined> {
                    return Promise.resolve(undefined);
                }
            })()
        );
        instantiationService.stub(IOpenerService, openerService);
        instantiationService.stub(IURLService, urlService);
        instantiationService.stub(
            ISessionsService,
            new (class extends mock<ISessionsService>() {
                readonly activeSession = constObservable(undefined);
            })()
        );
        stubSessionHostsFromSessionsService(instantiationService);

        await instantiationService.invokeFunction((accessor) =>
            CommandsRegistry.getCommand('workbench.agentSessions.action.openIssue')!.handler(accessor, session)
        );

        assert.deepStrictEqual(
            { handledUris: urlService.opened, opened: openerService.opened },
            { handledUris: [], opened: [{ resource: issueUri, openExternal: true }] }
        );
    });

    test('Open Issue uses the GitHub Pull Requests extension when available', async () => {
        const issueUri = URI.parse('https://github.com/owner/repo/issues/7');
        const session = createSessionWithIssue(issueUri);
        const instantiationService = new TestInstantiationService();
        const urlService = new TestURLService();
        const openerService = new TestOpenerService();
        instantiationService.stub(
            IExtensionService,
            new (class extends mock<IExtensionService>() {
                override getExtension(): Promise<IExtensionDescription | undefined> {
                    return asPromise(() => {
                        return new (class extends mock<IExtensionDescription>() {})();
                    });
                }
            })()
        );
        instantiationService.stub(IOpenerService, openerService);
        instantiationService.stub(IURLService, urlService);
        instantiationService.stub(
            ISessionsService,
            new (class extends mock<ISessionsService>() {
                readonly activeSession = constObservable(undefined);
            })()
        );
        stubSessionHostsFromSessionsService(instantiationService);

        await instantiationService.invokeFunction((accessor) =>
            CommandsRegistry.getCommand('workbench.agentSessions.action.openIssue')!.handler(accessor, session)
        );

        assert.deepStrictEqual(
            {
                handledUris: urlService.opened.map(({ uri, options }) => ({
                    scheme: uri.scheme,
                    authority: uri.authority,
                    path: uri.path,
                    query: JSON.parse(uri.query) as unknown,
                    trusted: options?.trusted
                })),
                opened: openerService.opened
            },
            {
                handledUris: [
                    {
                        scheme: 'code-oss',
                        authority: 'github.vscode-pull-request-github',
                        path: '/open-issue-webview',
                        query: { owner: 'owner', repo: 'repo', issueNumber: 7 },
                        trusted: true
                    }
                ],
                opened: []
            }
        );
    });

    test('Copy Issue URL falls back to the active session when no argument is provided', async () => {
        const issueUri = URI.parse('https://github.com/owner/repo/issues/7');
        const session = createSessionWithIssue(issueUri);
        const instantiationService = new TestInstantiationService();
        const clipboardService = new (class extends mock<IClipboardService>() {
            readonly writes: string[] = [];
            override writeText(text: string): Promise<void> {
                return asPromise(() => {
                    this.writes.push(text);
                });
            }
        })();
        instantiationService.stub(IClipboardService, clipboardService);
        instantiationService.stub(
            ISessionsService,
            new (class extends mock<ISessionsService>() {
                readonly activeSession = constObservable<ITestSessionWithChat | undefined>(
                    session as ITestSessionWithChat
                );
            })()
        );
        stubSessionHostsFromSessionsService(instantiationService);

        await instantiationService.invokeFunction((accessor) =>
            CommandsRegistry.getCommand('workbench.agentSessions.action.copyIssueUrl')!.handler(accessor)
        );

        assert.deepStrictEqual(clipboardService.writes, [issueUri.toString(true)]);
    });

    test('Copy Issue URL uses an explicit contextual issue', async () => {
        const secondIssueUri = URI.parse('https://github.com/upstream/project/issues/11');
        const secondIssue = { owner: 'upstream', repo: 'project', number: 11, uri: secondIssueUri };
        const instantiationService = new TestInstantiationService();
        const clipboardService = new (class extends mock<IClipboardService>() {
            readonly writes: string[] = [];
            override writeText(text: string): Promise<void> {
                return asPromise(() => {
                    this.writes.push(text);
                });
            }
        })();
        instantiationService.stub(IClipboardService, clipboardService);
        instantiationService.stub(
            ISessionsService,
            new (class extends mock<ISessionsService>() {
                readonly activeSession = constObservable(undefined);
            })()
        );
        stubSessionHostsFromSessionsService(instantiationService);

        await instantiationService.invokeFunction((accessor) =>
            CommandsRegistry.getCommand('workbench.agentSessions.action.copyIssueUrl')!.handler(accessor, {
                issue: secondIssue
            })
        );

        assert.deepStrictEqual(clipboardService.writes, [secondIssueUri.toString(true)]);
    });
});
