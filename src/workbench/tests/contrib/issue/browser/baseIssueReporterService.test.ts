/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { $ } from '@vswork/core/browser/dom.js';
import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { isCancellationError } from '@vswork/core/common/errors.js';
import { Emitter, Event as VSCodeEvent } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { IProductConfiguration } from '@vswork/core/common/product.js';
import { URI } from '@vswork/core/common/uri.js';
import { registerTestIframe } from '@vswork/core/tests/browser/testWindow.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { GitHubAuthorizationContext, GitHubRequestError } from '@vswork/platform/github/common/githubTypes.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { BaseIssueReporterService } from '../../../../src/contrib/issue/browser/baseIssueReporterService.js';
import { IIssueFormService, ISimilarIssue } from '../../../../src/contrib/issue/common/issue.js';
import {
    AuthenticationSession,
    IAuthenticationService
} from '../../../../src/services/authentication/common/authentication.js';

suite('BaseIssueReporterService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const currentIssue: ISimilarIssue = { html_url: 'https://github.com/owner/repo/issues/1', title: 'Current issue' };
    const staleIssue: ISimilarIssue = { html_url: 'https://github.com/owner/repo/issues/2', title: 'Stale issue' };

    function createDuplicateResponse(candidates: readonly ISimilarIssue[]): Response {
        return new (class extends Response {
            override json(): Promise<{ candidates: readonly ISimilarIssue[] }> {
                return Promise.resolve({ candidates });
            }
        })();
    }

    function createReporter(
        searchGitHubIssues: IIssueFormService['searchGitHubIssues'] = () => Promise.resolve([currentIssue]),
        fetcher: typeof fetch = () => {
            return Promise.reject(new Error('Unexpected duplicate search'));
        },
        submission: {
            accessToken?: string;
            authorization?: GitHubAuthorizationContext;
            getSessions?: IAuthenticationService['getSessions'];
            onDidChangeSessions?: IAuthenticationService['onDidChangeSessions'];
            createGitHubIssue?: IIssueFormService['createGitHubIssue'];
        } = {}
    ) {
        const iframe = document.createElement('iframe');
        document.body.appendChild(iframe);
        store.add(toDisposable(() => iframe.remove()));
        store.add(registerTestIframe(iframe));
        const targetWindow = iframe.contentWindow;
        assert.ok(targetWindow);
        const title = $<HTMLInputElement>('input#issue-title');
        const description = $<HTMLTextAreaElement>('textarea#description');
        const results = $('div#similar-issues');
        targetWindow.document.body.append(
            title,
            description,
            results,
            $('select#issue-type'),
            $('select#issue-source'),
            $('button#disableExtensions')
        );
        const styles = new Set(document.head.querySelectorAll('#codiconStyles'));
        store.add(
            toDisposable(() => {
                for (const style of document.head.querySelectorAll('#codiconStyles')) {
                    if (!styles.has(style)) {
                        style.remove();
                    }
                }
            })
        );
        const instantiationService = store.add(new TestInstantiationService());
        const events: string[] = [];
        instantiationService.stub(IIssueFormService, {
            searchGitHubIssues,
            createGitHubIssue: submission.createGitHubIssue,
            closeReporter: () =>
                asPromise(() => {
                    events.push('close');
                })
        });
        instantiationService.stub(IThemeService, {
            onDidProductIconThemeChange: VSCodeEvent.None,
            getProductIconTheme: () => ({ getIcon: () => undefined })
        });
        instantiationService.stub(IFileService, {});
        instantiationService.stub(IFileDialogService, {});
        instantiationService.stub(IContextMenuService, {});
        instantiationService.stub(IAuthenticationService, {
            onDidChangeSessions: submission.onDidChangeSessions ?? VSCodeEvent.None,
            getSessions: submission.getSessions ?? (() => Promise.resolve([]))
        });
        instantiationService.stub(IOpenerService, {
            open: (uri, options) =>
                asPromise(() => {
                    assert.deepStrictEqual(options, { openExternal: true });
                    events.push(uri.toString());
                    return true;
                })
        });
        const warnings: string[] = [];
        const errors: string[] = [];
        instantiationService.stub(ILogService, {
            warn: (message) => {
                warnings.push(message);
            },
            error: (message) => {
                errors.push(String(message));
            }
        });
        const reporter = store.add(
            instantiationService.createInstance(
                BaseIssueReporterService,
                false,
                {
                    styles: {},
                    zoomLevel: 0,
                    enabledExtensions: [],
                    restrictedMode: false,
                    isInstallationPure: true,
                    isSessionsWindow: false,
                    githubAccessToken: submission.accessToken ?? '',
                    githubAuthorization: submission.authorization
                },
                { type: 'test', arch: 'test', release: 'test' },
                new (class extends mock<IProductConfiguration>() {
                    override readonly nameShort = 'Test';
                    override readonly version = '1.0.0';
                    override readonly reportMarketplaceIssueUrl = 'https://github.com/owner/marketplace/issues';
                })(),
                targetWindow,
                true,
                fetcher
            )
        );
        reporter.issueReporterModel.update({
            selectedExtension: {
                id: 'publisher.extension',
                name: 'extension',
                displayName: 'Extension',
                version: '1.0.0',
                publisher: 'publisher',
                isBuiltin: false,
                isTheme: false,
                repositoryUrl: 'https://github.com/owner/extension',
                bugsUrl: undefined
            }
        });
        return { reporter, title, description, results, warnings, errors, events };
    }

    suite('GitHub submission', () => {
        const selected: AuthenticationSession = {
            id: 'selected-session',
            accessToken: 'selected-token',
            account: { id: 'selected-account', label: 'Selected' },
            scopes: ['public_repo'],
            authorizationServer: URI.parse('https://github.com')
        };
        const other: AuthenticationSession = {
            id: 'other-session',
            accessToken: 'other-token',
            account: { id: 'other-account', label: 'Other' },
            scopes: ['repo', 'user:email']
        };
        const authorization: GitHubAuthorizationContext = {
            providerId: 'github',
            sessionId: selected.id,
            accountId: selected.account.id,
            scopes: selected.scopes,
            authorizationServer: selected.authorizationServer?.toString()
        };

        test('submits with the selected grant after its token is renewed', async () => {
            const requests: Parameters<IIssueFormService['createGitHubIssue']>[] = [];
            const changes = store.add(new Emitter<void>());
            const renewedSession = { ...selected, accessToken: 'renewed-token' };
            let renewed = false;
            const { reporter, events } = createReporter(undefined, undefined, {
                accessToken: selected.accessToken,
                authorization,
                getSessions: () =>
                    asPromise(() => {
                        if (!renewed) {
                            renewed = true;
                            changes.fire();
                        }
                        return [other, renewedSession];
                    }),
                onDidChangeSessions: VSCodeEvent.map(changes.event, () => ({
                    providerId: 'github',
                    label: 'GitHub',
                    event: { added: [], removed: [], changed: [renewedSession] }
                })),
                createGitHubIssue: (...args) =>
                    asPromise(() => {
                        requests.push(args);
                        return currentIssue.html_url;
                    })
            });
            const result = await reporter.submitToGitHub('Report title', 'Report body', {
                owner: 'publisher',
                repositoryName: 'extension'
            });
            assert.deepStrictEqual(
                {
                    result,
                    requests: requests.map(([providerId, session, repository, request]) => [
                        providerId,
                        session,
                        repository,
                        request
                    ]),
                    events,
                    token: reporter.data.githubAccessToken
                },
                {
                    result: true,
                    requests: [
                        [
                            'github',
                            renewedSession,
                            { owner: 'publisher', repo: 'extension' },
                            { title: 'Report title', body: 'Report body' }
                        ]
                    ],
                    events: [currentIssue.html_url, 'close'],
                    token: renewedSession.accessToken
                }
            );
        });

        test('does not broaden the selected grant or substitute another account', async () => {
            let calls = 0;
            const { reporter, events, errors } = createReporter(undefined, undefined, {
                accessToken: selected.accessToken,
                authorization,
                getSessions: () => asPromise(() => [other, { ...selected, scopes: ['repo'] }]),
                createGitHubIssue: () =>
                    asPromise(() => {
                        calls++;
                        return currentIssue.html_url;
                    })
            });
            await assert.rejects(reporter.submitToGitHub('Title', 'Body', { owner: 'owner', repositoryName: 'repo' }), {
                kind: 'authentication'
            });
            assert.deepStrictEqual(
                { calls, events, errors },
                { calls: 0, events: [], errors: ['[IssueReporter] Failed to create GitHub issue'] }
            );
        });

        for (const error of [
            new GitHubRequestError('Forbidden', 'authorization', 403),
            new GitHubRequestError('Connection lost', 'network')
        ]) {
            test(`does not retry or open an issue after ${error.message}`, async () => {
                let calls = 0;
                const { reporter, events, errors } = createReporter(undefined, undefined, {
                    accessToken: selected.accessToken,
                    authorization,
                    getSessions: () => Promise.resolve([selected]),
                    createGitHubIssue: () =>
                        asPromise(() => {
                            calls++;
                            throw error;
                        })
                });
                const submission = reporter.submitToGitHub('Title', 'Body', { owner: 'owner', repositoryName: 'repo' });
                if (error.statusCode !== undefined) {
                    assert.strictEqual(await submission, false);
                } else {
                    await assert.rejects(submission, (candidate) => candidate === error);
                }
                assert.deepStrictEqual(
                    { calls, events, errors },
                    { calls: 1, events: [], errors: ['[IssueReporter] Failed to create GitHub issue'] }
                );
            });
        }

        test('closing the reporter cancels creation without late navigation', async () => {
            const started = new DeferredPromise<void>();
            const pending = new DeferredPromise<void>();
            let cancellationToken: CancellationToken | undefined;
            const { reporter, events, errors } = createReporter(undefined, undefined, {
                accessToken: selected.accessToken,
                authorization,
                getSessions: () => Promise.resolve([selected]),
                createGitHubIssue: async (_providerId, _session, _repository, _request, requestToken) => {
                    cancellationToken = requestToken;
                    void started.complete();
                    await pending.p;
                    return currentIssue.html_url;
                }
            });
            const rejected = assert.rejects(
                reporter.submitToGitHub('Title', 'Body', { owner: 'owner', repositoryName: 'repo' }),
                isCancellationError
            );
            await started.p;
            reporter.dispose();
            await pending.complete();
            await rejected;
            assert.deepStrictEqual(
                { aborted: cancellationToken?.isCancellationRequested, events, errors },
                { aborted: true, events: [], errors: [] }
            );
        });
    });

    for (const source of ['marketplace', 'extension'] as const) {
        for (const timing of ['debounce', 'active'] as const) {
            test(`stale duplicate results do not cancel a ${source} search during ${timing}`, () =>
                runWithFakedTimers({}, async () => {
                    const duplicates = new DeferredPromise<Response>();
                    const search = new DeferredPromise<readonly ISimilarIssue[]>();
                    const calls: { repo: string; title: string; cancellationToken: CancellationToken }[] = [];
                    const { reporter, results } = createReporter(
                        (repo, title, cancellationToken) => {
                            calls.push({ repo, title, cancellationToken });
                            return search.p;
                        },
                        () => duplicates.p
                    );
                    reporter.searchVSCodeIssues('Previous title', 'Previous description');
                    await timeout(301);
                    reporter.searchIssues('Current title', source === 'extension', source === 'marketplace');
                    if (timing === 'active') {
                        await timeout(301);
                    }
                    await duplicates.complete(createDuplicateResponse([staleIssue]));
                    await timeout(0);
                    if (timing === 'debounce') {
                        assert.strictEqual(calls.length, 0);
                    }
                    await timeout(301);
                    await search.complete([currentIssue]);
                    await timeout(0);
                    assert.deepStrictEqual(
                        {
                            calls: calls.map((call) => ({
                                repo: call.repo,
                                title: call.title,
                                aborted: call.cancellationToken.isCancellationRequested
                            })),
                            titles: Array.from(results.querySelectorAll('a'), (link) => link.textContent)
                        },
                        {
                            calls: [{ repo: `owner/${source}`, title: 'Current title', aborted: false }],
                            titles: [currentIssue.title]
                        }
                    );
                }));
        }
    }

    test('renders current product duplicate results without cancelling their request', () =>
        runWithFakedTimers({}, async () => {
            let request: RequestInit | undefined;
            const { reporter, results } = createReporter(undefined, (_url, init) =>
                asPromise(() => {
                    request = init;
                    return createDuplicateResponse([currentIssue]);
                })
            );
            reporter.searchVSCodeIssues('Current title', 'Current description');
            await timeout(301);
            assert.deepStrictEqual(
                {
                    method: request?.method,
                    body: request?.body,
                    aborted: request?.signal?.aborted,
                    titles: Array.from(results.querySelectorAll('a'), (link) => link.textContent)
                },
                {
                    method: 'POST',
                    body: JSON.stringify({ title: 'Current title', body: 'Current description' }),
                    aborted: false,
                    titles: [currentIssue.title]
                }
            );
        }));

    test('editing a Marketplace description does not start a product duplicate search', () =>
        runWithFakedTimers({}, async () => {
            let duplicateCalls = 0;
            const { reporter, title, description, results } = createReporter(undefined, () =>
                asPromise(() => {
                    duplicateCalls++;
                    return createDuplicateResponse([staleIssue]);
                })
            );
            reporter.issueReporterModel.update({ fileOnExtension: false, fileOnMarketplace: true });
            reporter.setEventHandlers();
            title.value = 'Current title';
            reporter.searchIssues(title.value, false, true);
            description.value = 'Updated description';
            description.dispatchEvent(new Event('input'));
            await timeout(301);
            assert.deepStrictEqual(
                { duplicateCalls, titles: Array.from(results.querySelectorAll('a'), (link) => link.textContent) },
                { duplicateCalls: 0, titles: [currentIssue.title] }
            );
        }));

    test('failed GitHub searches do not keep results for the previous title', () =>
        runWithFakedTimers({}, async () => {
            const failure = new DeferredPromise<readonly ISimilarIssue[]>();
            const { reporter, results, warnings } = createReporter(async (_repo, title) =>
                title === 'First title' ? [staleIssue] : failure.p
            );
            reporter.searchIssues('First title', false, true);
            await timeout(301);
            assert.strictEqual(results.querySelector('a')?.textContent, staleIssue.title);
            reporter.searchIssues('Second title', false, true);
            await timeout(301);
            await failure.error(new Error('Search quota exhausted'));
            await timeout(0);
            assert.deepStrictEqual(
                {
                    titles: Array.from(results.querySelectorAll('a'), (link) => link.textContent),
                    count: reporter.numberOfSearchResultsDisplayed,
                    warnings
                },
                { titles: [], count: 0, warnings: ['[IssueReporter] Error fetching GitHub issues'] }
            );
        }));

    for (const backend of ['github', 'duplicates'] as const) {
        for (const action of ['clear', 'dispose'] as const) {
            test(`${action} cancels a debounced ${backend} search`, () =>
                runWithFakedTimers({}, async () => {
                    let calls = 0;
                    const { reporter } = createReporter(
                        () =>
                            asPromise(() => {
                                calls++;
                                return [];
                            }),
                        () =>
                            asPromise(() => {
                                calls++;
                                return createDuplicateResponse([]);
                            })
                    );
                    reporter.searchIssues('Title', false, backend === 'github');
                    if (action === 'clear') {
                        reporter.clearSearchResults();
                    } else {
                        reporter.dispose();
                    }
                    await timeout(301);
                    assert.strictEqual(calls, 0);
                }));

            test(`${action} aborts an active ${backend} search and suppresses late results`, () =>
                runWithFakedTimers({}, async () => {
                    const pending = new DeferredPromise<void>();
                    let isCancelled: (() => boolean) | undefined;
                    const { reporter, results } = createReporter(
                        async (_repo, _title, requestToken) => {
                            isCancelled = () => requestToken.isCancellationRequested;
                            await pending.p;
                            return [staleIssue];
                        },
                        async (_url, init) => {
                            isCancelled = () => init?.signal?.aborted === true;
                            await pending.p;
                            return createDuplicateResponse([staleIssue]);
                        }
                    );
                    reporter.searchIssues('Title', false, backend === 'github');
                    await timeout(301);
                    if (action === 'clear') {
                        reporter.clearSearchResults();
                    } else {
                        reporter.dispose();
                    }
                    await pending.complete();
                    await timeout(0);
                    assert.deepStrictEqual(
                        { aborted: isCancelled?.(), text: results.textContent },
                        { aborted: true, text: '' }
                    );
                }));
        }
    }
});
