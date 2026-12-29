/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { IPlaywrightActionScope } from '../../../src/browserView/node/playwrightService.js';
import { PlaywrightTab } from '../../../src/browserView/node/playwrightTab.js';
import { AgentNetworkFilterService } from '../../../src/networkFilter/common/networkFilterService.js';
import { AgentNetworkDomainSettingId } from '../../../src/networkFilter/common/settings.js';
import { TestConfigurationService } from '../../configuration/common/testConfigurationService.js';

type PlaywrightPage = ConstructorParameters<typeof PlaywrightTab>[0];

class TestPage extends mock<PlaywrightPage>() {
    constructor(private readonly currentUrl: string) {
        super();
    }

    override on(): this {
        return this;
    }

    override off(): this {
        return this;
    }

    override url(): string {
        return this.currentUrl;
    }

    override consoleMessages() {
        return Promise.resolve([]);
    }

    override pageErrors() {
        return Promise.resolve([]);
    }

    override title(): Promise<string> {
        return Promise.resolve('Private page');
    }

    override ariaSnapshot(): Promise<string> {
        return Promise.resolve('Private page content');
    }
}

suite('PlaywrightTab', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('blocks agent access to reported parser-differential authorities', async () => {
        const configService = new TestConfigurationService();
        void configService.setUserConfiguration(AgentNetworkDomainSettingId.NetworkFilter, true);
        void configService.setUserConfiguration(AgentNetworkDomainSettingId.AllowedNetworkDomains, []);
        void configService.setUserConfiguration(AgentNetworkDomainSettingId.DeniedNetworkDomains, []);
        const networkFilterService = disposables.add(new AgentNetworkFilterService(configService));
        const actionScope: IPlaywrightActionScope = { activeCalls: 0 };
        const urls = [
            'http://a%40b@127.0.0.1:3000/private',
            'http://[::1]:3000/private',
            'http://[::ffff:7f00:1]:3000/private',
            'https://evil.com%2fx/',
            'https://evil.com%5c/'
        ];
        const results = await Promise.all(
            urls.map(async (url) => {
                const tab = new PlaywrightTab(new TestPage(url), actionScope, networkFilterService);
                let actionRan = false;
                let actionBlocked = false;
                try {
                    await tab.safeRunAgainstPage(() =>
                        asPromise(() => {
                            actionRan = true;
                        })
                    );
                } catch {
                    actionBlocked = true;
                }
                return { actionBlocked, actionRan, summary: await tab.getSummary() };
            })
        );

        assert.deepStrictEqual(
            results,
            urls.map((url) => ({
                actionBlocked: true,
                actionRan: false,
                summary: networkFilterService.formatError(URI.parse(url))
            }))
        );
    });

    function createDialogTab() {
        const configService = new TestConfigurationService();
        void configService.setUserConfiguration(AgentNetworkDomainSettingId.NetworkFilter, false);
        const networkFilterService = disposables.add(new AgentNetworkFilterService(configService));
        const page = new DialogPage('http://127.0.0.1:3000/');
        return { page, tab: new PlaywrightTab(page, { activeCalls: 0 }, networkFilterService) };
    }

    test('reports a dialog that an action opens after the action itself resolved', async () => {
        // Like a click whose `onclick` calls `alert()` only once the page processes the input: the dialog opens
        // when the frame is next asked to evaluate, after the action has resolved.
        const { page, tab } = createDialogTab();
        page.dialogsOnEvaluation.push('alert');

        const result = await tab
            .safeRunAgainstPage(() => Promise.resolve('clicked'))
            .catch((error: Error) => error.name);

        assert.deepStrictEqual(
            { result, summary: (await tab.getSummary()).includes('Active alert dialog: "alert"') },
            { result: 'DialogInterruptedError', summary: true }
        );
    });

    test('reports the next dialog that replying to a dialog lets the page open', async () => {
        // Like `confirm()` followed by `alert()`: the alert opens once the page continues after the reply.
        const { page, tab } = createDialogTab();
        page.openDialog('confirm');
        page.dialogsOnEvaluation.push('alert');

        await tab.replyToDialog(true);

        assert.deepStrictEqual(
            { accepted: page.accepted, summary: (await tab.getSummary()).includes('Active alert dialog: "alert"') },
            { accepted: ['confirm'], summary: true }
        );
    });

    test('an action that opens no dialog waits for one evaluation per frame', async () => {
        const { page, tab } = createDialogTab();

        const result = await tab.safeRunAgainstPage(() => Promise.resolve('clicked'));

        assert.deepStrictEqual({ result, evaluations: page.evaluations }, { result: 'clicked', evaluations: 2 });
    });
});

/** A page with two frames. Each evaluation opens the next of `dialogsOnEvaluation`, like input the page handles late. */
class DialogPage extends TestPage {
    private dialogListener: ((dialog: never) => void) | undefined;
    readonly dialogsOnEvaluation: string[] = [];
    readonly accepted: string[] = [];
    evaluations = 0;

    override on(event?: string, listener?: (dialog: never) => void): this {
        if (event === 'dialog') {
            this.dialogListener = listener;
        }
        return this;
    }

    override waitForFunction() {
        return new Promise<never>(() => {});
    }

    openDialog(type: string): void {
        this.dialogListener?.({
            type: () => type,
            message: () => type,
            accept: () =>
                asPromise(() => {
                    this.accepted.push(type);
                }),
            dismiss: async () => {}
        } as never);
    }

    override frames() {
        const frame = {
            evaluate: async () => {
                this.evaluations++;
                const type = this.dialogsOnEvaluation.shift();
                if (type) {
                    this.openDialog(type);
                    return new Promise<never>(() => {});
                }
                return undefined;
            }
        };
        return [frame, frame] as unknown as ReturnType<PlaywrightPage['frames']>;
    }
}
