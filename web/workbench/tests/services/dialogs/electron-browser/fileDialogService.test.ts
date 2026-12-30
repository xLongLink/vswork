/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { OpenDialogOptions, SaveDialogOptions } from '@vswork/core/parts/sandbox/common/electronTypes.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    IDialogService,
    IFileDialogService,
    IOpenDialogOptions,
    ISaveDialogOptions
} from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';
import { IWorkspacesService } from '@vswork/platform/workspaces/common/workspaces.js';
import * as sinon from 'sinon';

import { ISimpleFileDialog } from '../../../../src/services/dialogs/browser/simpleFileDialog.js';
import { FileDialogService } from '../../../../src/services/dialogs/electron-browser/fileDialogService.js';
import { IEditorService } from '../../../../src/services/editor/common/editorService.js';
import { BrowserWorkbenchEnvironmentService } from '../../../../src/services/environment/browser/environmentService.js';
import { IWorkbenchEnvironmentService } from '../../../../src/services/environment/common/environmentService.js';
import { IHistoryService } from '../../../../src/services/history/common/history.js';
import { IHostService } from '../../../../src/services/host/browser/host.js';
import { IPathService } from '../../../../src/services/path/common/pathService.js';
import { IRemoteAgentService } from '../../../../src/services/remote/common/remoteAgentService.js';
import { BrowserWorkspaceEditingService } from '../../../../src/services/workspaces/browser/workspaceEditingService.js';
import { IWorkspaceEditingService } from '../../../../src/services/workspaces/common/workspaceEditing.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

class TestFileDialogService extends FileDialogService {
    constructor(
        private simple: ISimpleFileDialog | undefined,
        @IHostService hostService: IHostService,
        @IWorkspaceContextService contextService: IWorkspaceContextService,
        @IHistoryService historyService: IHistoryService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IConfigurationService configurationService: IConfigurationService,
        @IFileService fileService: IFileService,
        @IOpenerService openerService: IOpenerService,
        @INativeHostService nativeHostService: INativeHostService,
        @IDialogService dialogService: IDialogService,
        @ILanguageService languageService: ILanguageService,
        @IWorkspacesService workspacesService: IWorkspacesService,
        @ILabelService labelService: ILabelService,
        @IPathService pathService: IPathService,
        @ICommandService commandService: ICommandService,
        @IEditorService editorService: IEditorService,
        @ICodeEditorService codeEditorService: ICodeEditorService,
        @ILogService logService: ILogService,
        @IRemoteAgentService remoteAgentService: IRemoteAgentService
    ) {
        super(
            hostService,
            contextService,
            historyService,
            environmentService,
            instantiationService,
            configurationService,
            fileService,
            openerService,
            nativeHostService,
            dialogService,
            languageService,
            workspacesService,
            labelService,
            pathService,
            commandService,
            editorService,
            codeEditorService,
            logService,
            remoteAgentService
        );
    }

    protected override getSimpleFileDialog() {
        if (this.simple) {
            return this.simple;
        } else {
            return super.getSimpleFileDialog();
        }
    }
}

suite('FileDialogService', function () {
    let instantiationService: TestInstantiationService;
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    const testFile: URI = URI.file('/test/file');

    setup(async function () {
        disposables.add((instantiationService = workbenchInstantiationService(undefined, disposables)));
        const configurationService = new TestConfigurationService();
        await configurationService.setUserConfiguration('files', { simpleDialog: { enable: true } });
        instantiationService.stub(IConfigurationService, configurationService);
    });

    test('Local - open/save workspaces availableFilesystems', async function () {
        class TestSimpleFileDialog implements ISimpleFileDialog {
            showOpenDialog(options: IOpenDialogOptions): Promise<URI[] | undefined> {
                return asPromise(() => {
                    assert.strictEqual(options.availableFileSystems?.length, 1);
                    assert.strictEqual(options.availableFileSystems[0], Schemas.file);
                    return [testFile];
                });
            }
            showSaveDialog(options: ISaveDialogOptions): Promise<URI | undefined> {
                return asPromise(() => {
                    assert.strictEqual(options.availableFileSystems?.length, 1);
                    assert.strictEqual(options.availableFileSystems[0], Schemas.file);
                    return testFile;
                });
            }
            dispose(): void {}
        }

        const dialogService = instantiationService.createInstance(TestFileDialogService, new TestSimpleFileDialog());
        instantiationService.set(IFileDialogService, dialogService);
        const workspaceService: IWorkspaceEditingService = disposables.add(
            instantiationService.createInstance(BrowserWorkspaceEditingService)
        );
        assert.strictEqual((await workspaceService.pickNewWorkspacePath())?.path.startsWith(testFile.path), true);
        assert.strictEqual(await dialogService.pickWorkspaceAndOpen({}), undefined);
    });

    test('Virtual - open/save workspaces availableFilesystems', async function () {
        class TestSimpleFileDialog {
            showOpenDialog(options: IOpenDialogOptions): Promise<URI[] | undefined> {
                return asPromise(() => {
                    assert.strictEqual(options.availableFileSystems?.length, 1);
                    assert.strictEqual(options.availableFileSystems[0], Schemas.file);
                    return [testFile];
                });
            }
            showSaveDialog(options: ISaveDialogOptions): Promise<URI | undefined> {
                return asPromise(() => {
                    assert.strictEqual(options.availableFileSystems?.length, 1);
                    assert.strictEqual(options.availableFileSystems[0], Schemas.file);
                    return testFile;
                });
            }
            dispose(): void {}
        }

        instantiationService.stub(
            IPathService,
            new (class {
                defaultUriScheme: string = 'vscode-virtual-test';
                userHome = () => Promise.resolve(URI.file('/user/home'));
            })() as IPathService
        );
        const dialogService = instantiationService.createInstance(TestFileDialogService, new TestSimpleFileDialog());
        instantiationService.set(IFileDialogService, dialogService);
        const workspaceService: IWorkspaceEditingService = disposables.add(
            instantiationService.createInstance(BrowserWorkspaceEditingService)
        );
        assert.strictEqual((await workspaceService.pickNewWorkspacePath())?.path.startsWith(testFile.path), true);
        assert.strictEqual(await dialogService.pickWorkspaceAndOpen({}), undefined);
    });

    test('Remote - open/save workspaces availableFilesystems', async function () {
        class TestSimpleFileDialog implements ISimpleFileDialog {
            showOpenDialog(options: IOpenDialogOptions): Promise<URI[] | undefined> {
                return asPromise(() => {
                    assert.strictEqual(options.availableFileSystems?.length, 2);
                    assert.strictEqual(options.availableFileSystems[0], Schemas.vscodeRemote);
                    assert.strictEqual(options.availableFileSystems[1], Schemas.file);
                    return [testFile];
                });
            }
            showSaveDialog(options: ISaveDialogOptions): Promise<URI | undefined> {
                return asPromise(() => {
                    assert.strictEqual(options.availableFileSystems?.length, 2);
                    assert.strictEqual(options.availableFileSystems[0], Schemas.vscodeRemote);
                    assert.strictEqual(options.availableFileSystems[1], Schemas.file);
                    return testFile;
                });
            }
            dispose(): void {}
        }

        instantiationService.set(
            IWorkbenchEnvironmentService,
            new (class extends mock<BrowserWorkbenchEnvironmentService>() {
                override get remoteAuthority() {
                    return 'testRemote';
                }
            })()
        );
        instantiationService.stub(
            IPathService,
            new (class {
                defaultUriScheme: string = Schemas.vscodeRemote;
                userHome = () => Promise.resolve(URI.file('/user/home'));
            })() as IPathService
        );
        const dialogService = instantiationService.createInstance(TestFileDialogService, new TestSimpleFileDialog());
        instantiationService.set(IFileDialogService, dialogService);
        const workspaceService: IWorkspaceEditingService = disposables.add(
            instantiationService.createInstance(BrowserWorkspaceEditingService)
        );
        assert.strictEqual((await workspaceService.pickNewWorkspacePath())?.path.startsWith(testFile.path), true);
        assert.strictEqual(await dialogService.pickWorkspaceAndOpen({}), undefined);
    });

    test('Remote - filters default files/folders to RA (#195938)', async function () {
        class TestSimpleFileDialog implements ISimpleFileDialog {
            showOpenDialog(): Promise<URI[] | undefined> {
                return Promise.resolve([testFile]);
            }
            showSaveDialog(): Promise<URI | undefined> {
                return Promise.resolve(testFile);
            }
            dispose(): void {}
        }
        instantiationService.set(
            IWorkbenchEnvironmentService,
            new (class extends mock<BrowserWorkbenchEnvironmentService>() {
                override get remoteAuthority() {
                    return 'testRemote';
                }
            })()
        );
        instantiationService.stub(
            IPathService,
            new (class {
                defaultUriScheme: string = Schemas.vscodeRemote;
                userHome = () => Promise.resolve(URI.file('/user/home'));
            })() as IPathService
        );

        const dialogService = instantiationService.createInstance(TestFileDialogService, new TestSimpleFileDialog());
        const historyService = instantiationService.get(IHistoryService);
        const getLastActiveWorkspaceRoot = sinon.spy(historyService, 'getLastActiveWorkspaceRoot');
        const getLastActiveFile = sinon.spy(historyService, 'getLastActiveFile');

        await dialogService.defaultFilePath();
        assert.deepStrictEqual(getLastActiveFile.args, [[Schemas.vscodeRemote, 'testRemote']]);
        assert.deepStrictEqual(getLastActiveWorkspaceRoot.args, [[Schemas.vscodeRemote, 'testRemote']]);

        await dialogService.defaultFolderPath();
        assert.deepStrictEqual(getLastActiveWorkspaceRoot.args[1], [Schemas.vscodeRemote, 'testRemote']);
    });

    test('Native dialogs always provide an explicit default path', async function () {
        const configurationService = new TestConfigurationService();
        await configurationService.setUserConfiguration('files', { simpleDialog: { enable: false } });
        instantiationService.stub(IConfigurationService, configurationService);

        const nativeOptions: { open: (string | undefined)[]; save: (string | undefined)[] } = { open: [], save: [] };
        instantiationService.stub(
            INativeHostService,
            new (class extends mock<INativeHostService>() {
                override showOpenDialog(options: OpenDialogOptions) {
                    return asPromise(() => {
                        nativeOptions.open.push(options.defaultPath);
                        return { canceled: true, filePaths: [] };
                    });
                }

                override showSaveDialog(options: SaveDialogOptions) {
                    return asPromise(() => {
                        nativeOptions.save.push(options.defaultPath);
                        return { canceled: true, filePath: '' };
                    });
                }
            })()
        );

        const simplifiedDialog = new (class implements ISimpleFileDialog {
            showOpenDialog(): Promise<URI[] | undefined> {
                throw new Error('Unexpected simplified open dialog');
            }

            showSaveDialog(): Promise<URI | undefined> {
                throw new Error('Unexpected simplified save dialog');
            }

            dispose(): void {}
        })();
        const dialogService = instantiationService.createInstance(TestFileDialogService, simplifiedDialog);
        const defaultFolder = URI.file('/default/folder');
        const defaultFile = URI.file('/default/file');
        const providedOpen = URI.file('/provided/open');
        const providedSave = URI.file('/provided/save');
        sinon.stub(dialogService, 'defaultFolderPath').resolves(defaultFolder);
        sinon.stub(dialogService, 'defaultFilePath').resolves(defaultFile);

        await dialogService.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false });
        await dialogService.showOpenDialog({ canSelectFiles: true, canSelectFolders: true, canSelectMany: false });
        await dialogService.showOpenDialog({
            defaultUri: providedOpen,
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false
        });
        await dialogService.showSaveDialog({});
        await dialogService.showSaveDialog({ defaultUri: providedSave });

        assert.deepStrictEqual(nativeOptions, {
            open: [defaultFolder.fsPath, defaultFile.fsPath, providedOpen.fsPath],
            save: [defaultFile.fsPath, providedSave.fsPath]
        });
    });
});
