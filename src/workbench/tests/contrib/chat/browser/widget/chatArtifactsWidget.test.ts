/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { addDisposableListener, EventType } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { isWeb } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileContent, IFileService, IFileStatWithMetadata } from '@vswork/platform/files/common/files.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import {
    ISharedWebContentExtractorService,
    NullSharedWebContentExtractorService
} from '@vswork/platform/webContentExtractor/common/webContentExtractor.js';

import { IChatImageCarouselService } from '../../../../../src/contrib/chat/browser/chatImageCarouselService.js';
import { ChatArtifactsWidget } from '../../../../../src/contrib/chat/browser/widget/chatArtifactsWidget.js';
import {
    IArtifactSourceGroup,
    IChatArtifacts,
    IChatArtifactsService
} from '../../../../../src/contrib/chat/common/tools/chatArtifactsService.js';
import { workbenchInstantiationService } from '../../../../browser/workbenchTestServices.js';

suite('ChatArtifactsWidget', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const generatedName = 'generated-image-a1b2c3d4e5f6.jpg';

    for (const { source, fileName, expectedName, image } of [
        {
            source: 'vscode-agent-host://remote/output.jpeg?version=1',
            fileName: generatedName,
            expectedName: generatedName,
            image: true
        },
        {
            source: 'vscode-agent-host://remote/opaque?version=1',
            fileName: generatedName,
            expectedName: generatedName,
            image: true
        },
        { source: 'file:///reports/plan.md', fileName: undefined, expectedName: 'plan.md', image: false }
    ]) {
        const browserDownload = isWeb && image;
        for (const cancelled of browserDownload ? [false] : [false, true]) {
            test(`saving ${source} preserves its source URI and suggested filename (cancelled=${cancelled})`, async () => {
                const instantiationService = workbenchInstantiationService(undefined, store);
                instantiationService.stub(ICommandService, upcastPartial<ICommandService>({}));
                instantiationService.stub(IOpenerService, upcastPartial<IOpenerService>({}));
                instantiationService.stub(IChatImageCarouselService, upcastPartial<IChatImageCarouselService>({}));
                instantiationService.stub(
                    ISharedWebContentExtractorService,
                    new NullSharedWebContentExtractorService()
                );

                const sourceUri = URI.parse(source);
                const targetUri = URI.file('/selected/artifact');
                const reads: string[] = [];
                const writes: { uri: string; content: string }[] = [];
                const saved = new DeferredPromise<string | undefined>();
                let suggestedName: string | undefined;
                let downloadName: string | undefined;
                if (browserDownload) {
                    store.add(
                        addDisposableListener(mainWindow.document, EventType.CLICK, (event) => {
                            const anchor = event.target;
                            if (anchor instanceof HTMLAnchorElement && anchor.download) {
                                event.preventDefault();
                                downloadName = anchor.download;
                                void saved.complete(anchor.href);
                            }
                        })
                    );
                }
                instantiationService.stub(
                    IChatArtifactsService,
                    upcastPartial<IChatArtifactsService>({
                        getArtifacts: () =>
                            upcastPartial<IChatArtifacts>({
                                artifactGroups: constObservable<readonly IArtifactSourceGroup[]>([
                                    {
                                        source: { kind: 'rules' },
                                        artifacts: [
                                            {
                                                label: 'Friendly label',
                                                uri: sourceUri.toString(),
                                                fileName,
                                                type: 'screenshot'
                                            }
                                        ]
                                    }
                                ])
                            })
                    })
                );
                instantiationService.stub(
                    IFileDialogService,
                    upcastPartial<IFileDialogService>({
                        defaultFilePath: () => asPromise(() => URI.file('/saved')),
                        showSaveDialog: (options) =>
                            asPromise(() => {
                                suggestedName = options.defaultUri?.path;
                                if (cancelled) {
                                    void saved.complete(undefined);
                                }
                                return cancelled ? undefined : targetUri;
                            })
                    })
                );
                instantiationService.stub(
                    IFileService,
                    upcastPartial<IFileService>({
                        readFile: (resource) =>
                            asPromise(() => {
                                reads.push(resource.toString());
                                return upcastPartial<IFileContent>({ value: VSBuffer.fromString('image bytes') });
                            }),
                        writeFile: (resource, content) =>
                            asPromise(() => {
                                assert.ok(content instanceof VSBuffer);
                                writes.push({ uri: resource.toString(), content: content.toString() });
                                void saved.complete(undefined);
                                return upcastPartial<IFileStatWithMetadata>({});
                            })
                    })
                );
                const widget = store.add(instantiationService.createInstance(ChatArtifactsWidget));
                mainWindow.document.body.appendChild(widget.domNode);
                store.add(toDisposable(() => widget.domNode.remove()));
                widget.setSessionResource(URI.parse('chat-session://test/generated-images'));
                const saveButton = widget.domNode.querySelector<HTMLElement>(
                    '.chat-artifacts-list-actions .codicon-save'
                );
                assert.ok(saveButton);
                saveButton.click();
                const downloadUrl = await saved.p;
                const downloadedContent = downloadUrl ? await (await fetch(downloadUrl)).text() : undefined;

                assert.deepStrictEqual(
                    {
                        label: widget.domNode.querySelector('.chat-artifacts-list-label')?.textContent,
                        suggestedName,
                        downloadName,
                        downloadedContent,
                        reads,
                        writes
                    },
                    {
                        label: 'Friendly label',
                        suggestedName: browserDownload ? undefined : `/saved/${expectedName}`,
                        downloadName: browserDownload ? expectedName : undefined,
                        downloadedContent: browserDownload ? 'image bytes' : undefined,
                        reads: cancelled ? [] : [sourceUri.toString()],
                        writes:
                            cancelled || browserDownload ? [] : [{ uri: targetUri.toString(), content: 'image bytes' }]
                    }
                );
            });
        }
    }
});
