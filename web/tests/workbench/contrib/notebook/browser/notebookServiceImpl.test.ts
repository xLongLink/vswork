/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';

import { NotebookProviderInfoStore } from '../../../../../src/vs/workbench/contrib/notebook/browser/services/notebookServiceImpl.js';
import { INotebookEditorModelResolverService } from '../../../../../src/vs/workbench/contrib/notebook/common/notebookEditorModelResolverService.js';
import { NotebookProviderInfo } from '../../../../../src/vs/workbench/contrib/notebook/common/notebookProvider.js';
import { EditorResolverService } from '../../../../../src/vs/workbench/services/editor/browser/editorResolverService.js';
import { RegisteredEditorPriority } from '../../../../../src/vs/workbench/services/editor/common/editorResolverService.js';
import { IExtensionService, nullExtensionDescription } from '../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

suite('NotebookProviderInfoStore', function () {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test(`Can't open untitled notebooks in test #119363`, function () {
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        const store = new NotebookProviderInfoStore(
            new (class extends mock<IStorageService>() {
                override get() {
                    return '';
                }
                override store() {}
                override getObject() {
                    return {};
                }
            })(),
            new (class extends mock<IExtensionService>() {
                override onDidRegisterExtensions = Event.None;
            })(),
            disposables.add(instantiationService.createInstance(EditorResolverService)),
            new TestConfigurationService(),
            new (class extends mock<IAccessibilityService>() {
                override onDidChangeScreenReaderOptimized: Event<void> = Event.None;
            })(),
            instantiationService,
            new (class extends mock<IFileService>() {
                override hasProvider() {
                    return true;
                }
            })(),
            new (class extends mock<INotebookEditorModelResolverService>() {})(),
            new (class extends mock<IUriIdentityService>() {})()
        );
        disposables.add(store);

        const fooInfo = new NotebookProviderInfo({
            extension: nullExtensionDescription.identifier,
            id: 'foo',
            displayName: 'foo',
            selectors: [{ filenamePattern: '*.foo' }],
            priority: RegisteredEditorPriority.default,
            providerDisplayName: 'foo'
        });
        const barInfo = new NotebookProviderInfo({
            extension: nullExtensionDescription.identifier,
            id: 'bar',
            displayName: 'bar',
            selectors: [{ filenamePattern: '*.bar' }],
            priority: RegisteredEditorPriority.default,
            providerDisplayName: 'bar'
        });

        store.add(fooInfo);
        store.add(barInfo);

        assert.ok(store.get('foo'));
        assert.ok(store.get('bar'));
        assert.ok(!store.get('barfoo'));

        let providers = store.getContributedNotebook(URI.parse('file:///test/nb.foo'));
        assert.strictEqual(providers.length, 1);
        assert.strictEqual(providers[0] === fooInfo, true);

        providers = store.getContributedNotebook(URI.parse('file:///test/nb.bar'));
        assert.strictEqual(providers.length, 1);
        assert.strictEqual(providers[0] === barInfo, true);

        providers = store.getContributedNotebook(URI.parse('untitled:///Untitled-1'));
        assert.strictEqual(providers.length, 2);
        assert.strictEqual(providers[0] === fooInfo, true);
        assert.strictEqual(providers[1] === barInfo, true);

        providers = store.getContributedNotebook(URI.parse('untitled:///test/nb.bar'));
        assert.strictEqual(providers.length, 1);
        assert.strictEqual(providers[0] === barInfo, true);
    });
});
