/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import {
    IWorkspaceTrustManagementService,
    WorkspaceTrustUriResponse
} from '@vswork/platform/workspace/common/workspaceTrust.js';

import { requestSessionWorkspaceTrust } from '../../../../src/services/sessions/browser/worktreeTrust.js';
import { ISessionFolder, ISessionWorkspace } from '../../../../src/services/sessions/common/session.js';
import { WorkspaceTrustRequestService } from '../../../../src/services/workspaces/common/workspaceTrust.js';

suite('Sessions - requestSessionWorkspaceTrust', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    const alpha = URI.file('/work/alpha');
    const beta = URI.file('/work/beta');
    const trustedFolder = URI.file('/work/trusted');

    /** Opens a session in `folders`, answering each trust dialog shown with `accept`: whether it opens, the folders of each dialog, and the folders then trusted. */
    async function openSession(folders: URI[], accept: boolean) {
        const trusted = new Set([trustedFolder.path]);
        const trustManagement = new (class extends mock<IWorkspaceTrustManagementService>() {
            override getUriTrustInfo(uri: URI) {
                return asPromise(() => {
                    return { uri, trusted: trusted.has(uri.path) };
                });
            }
            override setUrisTrust(uris: URI[], value: boolean) {
                return asPromise(() => {
                    for (const uri of uris) {
                        if (value) {
                            trusted.add(uri.path);
                        } else {
                            trusted.delete(uri.path);
                        }
                    }
                });
            }
        })();
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(IConfigurationService, new TestConfigurationService());
        instantiationService.stub(IWorkspaceTrustManagementService, trustManagement);
        instantiationService.stub(INotificationService, new TestNotificationService());
        const trustRequests = store.add(instantiationService.createInstance(WorkspaceTrustRequestService));
        const dialogs: string[][] = [];
        store.add(
            trustRequests.onDidInitiateResourcesTrustRequest((options) => {
                dialogs.push((options.uris ?? [options.uri]).map((uri) => uri.path));
                void trustRequests.completeResourcesTrustRequest(
                    options.uri,
                    accept ? WorkspaceTrustUriResponse.Open : WorkspaceTrustUriResponse.Cancel
                );
            })
        );
        const workspace = upcastPartial<ISessionWorkspace>({
            requiresWorkspaceTrust: true,
            folders: folders.map((folder) => upcastPartial<ISessionFolder>({ root: folder, workingDirectory: folder }))
        });
        const opens = await requestSessionWorkspaceTrust(workspace, () => undefined, trustManagement, trustRequests);
        return { opens, dialogs, trusted: [...trusted].sort() };
    }

    test('asks for all the untrusted folders of a session in one dialog, and opens it only when they are trusted', async () => {
        assert.deepStrictEqual(
            {
                accepted: await openSession([alpha, trustedFolder, beta], true),
                declined: await openSession([alpha, trustedFolder, beta], false),
                alreadyTrusted: await openSession([trustedFolder], true)
            },
            {
                accepted: {
                    opens: true,
                    dialogs: [['/work/alpha', '/work/beta']],
                    trusted: ['/work/alpha', '/work/beta', '/work/trusted']
                },
                declined: { opens: false, dialogs: [['/work/alpha', '/work/beta']], trusted: ['/work/trusted'] },
                alreadyTrusted: { opens: true, dialogs: [], trusted: ['/work/trusted'] }
            }
        );
    });
});
