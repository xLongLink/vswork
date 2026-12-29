/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { insert } from '@vswork/core/common/arrays.js';
import { asPromise } from '@vswork/core/common/async.js';
import { VSBuffer, VSBufferReadable, VSBufferReadableStream } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { ReadableStreamEvents } from '@vswork/core/common/stream.js';
import { URI } from '@vswork/core/common/uri.js';
import { IChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ModelService } from '@vswork/editor/common/services/modelService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileDialogService, INativeOpenDialogOptions } from '@vswork/platform/dialogs/common/dialogs.js';
import { IEnvironmentService, INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IExtensionManagementService } from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { AbstractNativeExtensionTipsService } from '@vswork/platform/extensionManagement/common/extensionTipsService.js';
import { IExtensionRecommendationNotificationService } from '@vswork/platform/extensionRecommendations/common/extensionRecommendations.js';
import {
    FileSystemProviderCapabilities,
    FileType,
    IFileDeleteOptions,
    IFileOpenOptions,
    IFileOverwriteOptions,
    IFileReadStreamOptions,
    IFileService,
    IFileSystemProvider,
    IFileWriteOptions,
    IStat,
    IWatchOptions
} from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import {
    IApplicationBadge,
    INativeAppWindows,
    INativeHostOptions,
    INativeHostService,
    INativeSystemWideKeybinding,
    INativeSystemWideKeybindingResult,
    INativeZipFile,
    INativeZipResult,
    IOSProperties,
    IOSStatistics,
    IToastOptions,
    IToastResult,
    PowerSaveBlockerType,
    SystemIdleState,
    ThermalState
} from '@vswork/platform/native/common/native.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { AuthInfo, Credentials } from '@vswork/platform/request/common/request.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { IPartsSplash } from '@vswork/platform/theme/common/themeService.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { FileUserDataProvider } from '@vswork/platform/userData/common/fileUserDataProvider.js';
import { UserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import {
    IColorScheme,
    IOpenedMainWindow,
    IOpenEmptyWindowOptions,
    IOpenWindowOptions,
    IPoint,
    IRectangle,
    IWindowFolderLocation,
    IWindowOpenable
} from '@vswork/platform/window/common/window.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IEditorService } from '../../src/services/editor/common/editorService.js';
import { INativeWorkbenchEnvironmentService } from '../../src/services/environment/electron-browser/environmentService.js';
import { IFilesConfigurationService } from '../../src/services/filesConfiguration/common/filesConfigurationService.js';
import { ILifecycleService } from '../../src/services/lifecycle/common/lifecycle.js';
import { IPathService } from '../../src/services/path/common/pathService.js';
import { ITextEditorService } from '../../src/services/textfile/common/textEditorService.js';
import { ITextFileService } from '../../src/services/textfile/common/textfiles.js';
import { NativeTextFileService } from '../../src/services/textfile/electron-browser/nativeTextFileService.js';
import { IWorkingCopyBackupMeta, IWorkingCopyIdentifier } from '../../src/services/workingCopy/common/workingCopy.js';
import { IWorkingCopyBackupService } from '../../src/services/workingCopy/common/workingCopyBackup.js';
import { IWorkingCopyService } from '../../src/services/workingCopy/common/workingCopyService.js';
import { NativeWorkingCopyBackupService } from '../../src/services/workingCopy/electron-browser/workingCopyBackupService.js';
import {
    ITestInstantiationService,
    TestEncodingOracle,
    TestEnvironmentService,
    TestFileDialogService,
    TestFilesConfigurationService,
    TestLifecycleService,
    TestTextFileService,
    workbenchInstantiationService as browserWorkbenchInstantiationService
} from '../browser/workbenchTestServices.js';
import { TestContextService, TestFileService } from '../common/workbenchTestServices.js';

export class TestSharedProcessService implements ISharedProcessService {
    declare readonly _serviceBrand: undefined;

    createRawConnection(): never {
        throw new Error('Not Implemented');
    }
    getChannel(_channelName: string): IChannel {
        return { listen: () => Event.None, call: () => Promise.reject(new Error('Not implemented')) };
    }
    registerChannel(_channelName: string, _channel: unknown): void {}
    notifyRestored(): void {}
}

export class TestNativeHostService implements INativeHostService {
    async closeProject(): Promise<void> {}
    declare readonly _serviceBrand: undefined;

    readonly windowId = -1;

    readonly onDidOpenMainWindow: Event<number> = Event.None;
    readonly onDidMaximizeWindow: Event<number> = Event.None;
    readonly onDidUnmaximizeWindow: Event<number> = Event.None;
    readonly onDidFocusMainWindow: Event<number> = Event.None;
    readonly onDidBlurMainWindow: Event<number> = Event.None;
    readonly onDidFocusMainOrAuxiliaryWindow: Event<number> = Event.None;
    readonly onDidBlurMainOrAuxiliaryWindow: Event<number> = Event.None;
    readonly onDidSuspendOS: Event<void> = Event.None;
    readonly onDidResumeOS: Event<unknown> = Event.None;
    readonly onDidChangeOnBatteryPower: Event<boolean> = Event.None;
    readonly onDidChangeThermalState: Event<ThermalState> = Event.None;
    readonly onDidChangeSpeedLimit: Event<number> = Event.None;
    readonly onWillShutdownOS: Event<void> = Event.None;
    readonly onDidLockScreen: Event<void> = Event.None;
    readonly onDidUnlockScreen: Event<void> = Event.None;
    onDidChangeColorScheme = Event.None;
    onDidChangePassword = Event.None;
    readonly onDidTriggerWindowSystemContextMenu: Event<{ windowId: number; x: number; y: number }> = Event.None;
    onDidChangeWindowFullScreen = Event.None;
    onDidChangeWindowAlwaysOnTop = Event.None;
    onDidChangeDisplay = Event.None;
    onDidChangeGPUCompositing = Event.None;

    windowCount = Promise.resolve(1);
    getWindowCount(): Promise<number> {
        return this.windowCount;
    }

    getWindows(): Promise<IOpenedMainWindow[]> {
        return Promise.resolve([]);
    }
    getActiveWindowId(): Promise<number | undefined> {
        return Promise.resolve(undefined);
    }
    getActiveWindowPosition(): Promise<IRectangle | undefined> {
        return Promise.resolve(undefined);
    }
    getNativeWindowHandle(_windowId: number): Promise<VSBuffer | undefined> {
        return Promise.resolve(undefined);
    }

    openWindow(options?: IOpenEmptyWindowOptions): Promise<void>;
    openWindow(toOpen: IWindowOpenable[], options?: IOpenWindowOptions): Promise<void>;
    openWindow(_arg1?: IOpenEmptyWindowOptions | IWindowOpenable[], _arg2?: IOpenWindowOptions): Promise<void> {
        throw new Error('Method not implemented.');
    }

    syncSystemWideKeybindings(_keybindings: INativeSystemWideKeybinding[]): Promise<INativeSystemWideKeybindingResult> {
        return Promise.resolve({ failed: [] });
    }

    async toggleFullScreen(): Promise<void> {}
    async handleTitleDoubleClick(): Promise<void> {}
    isMaximized(): Promise<boolean> {
        return Promise.resolve(true);
    }
    isFullScreen(): Promise<boolean> {
        return Promise.resolve(true);
    }
    async maximizeWindow(): Promise<void> {}
    async unmaximizeWindow(): Promise<void> {}
    async minimizeWindow(): Promise<void> {}
    async moveWindowTop(_options?: INativeHostOptions): Promise<void> {}
    isWindowAlwaysOnTop(_options?: INativeHostOptions): Promise<boolean> {
        return Promise.resolve(false);
    }
    async toggleWindowAlwaysOnTop(_options?: INativeHostOptions): Promise<void> {}
    async setWindowAlwaysOnTop(_alwaysOnTop: boolean, _options?: INativeHostOptions): Promise<void> {}
    async setWindowFolderLocation(
        _folderLocation: IWindowFolderLocation | undefined,
        _options?: INativeHostOptions
    ): Promise<void> {}
    getCursorScreenPoint(): Promise<{
        readonly point: IPoint;
        readonly display: IRectangle;
        readonly workArea: IRectangle;
    }> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    async positionWindow(_position: IRectangle, _options?: INativeHostOptions): Promise<void> {}
    async showWindow(_options?: INativeHostOptions): Promise<void> {}
    async hideWindow(_options?: INativeHostOptions): Promise<void> {}
    async setWindowOpacity(_opacity: number, _options?: INativeHostOptions): Promise<void> {}
    async setWindowIgnoreMouseEvents(_ignore: boolean, _options?: INativeHostOptions): Promise<void> {}
    async updateWindowControls(_options: {
        height?: number;
        backgroundColor?: string;
        foregroundColor?: string;
    }): Promise<void> {}
    async updateWindowAccentColor(_color: string): Promise<void> {}
    async setMinimumSize(_width: number | undefined, _height: number | undefined): Promise<void> {}
    async saveWindowSplash(_value: IPartsSplash): Promise<void> {}
    async setBackgroundThrottling(_throttling: boolean): Promise<void> {}
    async focusWindow(_options?: INativeHostOptions): Promise<void> {}
    showMessageBox(_options: Electron.MessageBoxOptions): Promise<Electron.MessageBoxReturnValue> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    showSaveDialog(_options: Electron.SaveDialogOptions): Promise<Electron.SaveDialogReturnValue> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    showOpenDialog(_options: Electron.OpenDialogOptions): Promise<Electron.OpenDialogReturnValue> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    async pickFileFolderAndOpen(_options: INativeOpenDialogOptions): Promise<void> {}
    async pickFileAndOpen(_options: INativeOpenDialogOptions): Promise<void> {}
    async pickFolderAndOpen(_options: INativeOpenDialogOptions): Promise<void> {}
    async pickWorkspaceAndOpen(_options: INativeOpenDialogOptions): Promise<void> {}
    async showItemInFolder(_path: string): Promise<void> {}
    async startFileDrag(_path: string): Promise<void> {}
    async setRepresentedFilename(_path: string): Promise<void> {}
    isAdmin(): Promise<boolean> {
        return Promise.resolve(false);
    }
    async writeElevated(_source: URI, _target: URI): Promise<void> {}
    isRunningUnderARM64Translation(): Promise<boolean> {
        return Promise.resolve(false);
    }
    getOSProperties(): Promise<IOSProperties> {
        return Promise.resolve({ type: '', release: '', arch: '', platform: '', cpus: [] });
    }
    getOSStatistics(): Promise<IOSStatistics> {
        return Promise.resolve({ totalmem: 0, freemem: 0, loadavg: [] });
    }
    getFreeDiskSpace(): Promise<number> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    getOSVirtualMachineHint(): Promise<number> {
        return Promise.resolve(0);
    }
    isGPUCompositingEnabled(): Promise<boolean> {
        return Promise.resolve(false);
    }
    getOSColorScheme(): Promise<IColorScheme> {
        return Promise.resolve({ dark: true, highContrast: false });
    }
    hasWSLFeatureInstalled(): Promise<boolean> {
        return Promise.resolve(false);
    }
    getProcessId(): Promise<number> {
        return Promise.reject(new Error('Method not implemented.'));
    }
    async killProcess(): Promise<void> {}
    async setDocumentEdited(_edited: boolean): Promise<void> {}
    async setApplicationBadge(_badge: IApplicationBadge | undefined): Promise<void> {}
    openExternal(_url: string, _defaultApplication?: string): Promise<boolean> {
        return Promise.resolve(false);
    }
    async updateTouchBar(): Promise<void> {}
    async moveItemToTrash(): Promise<void> {}
    getMediaAccessStatus(
        _mediaType: 'microphone' | 'camera' | 'screen'
    ): Promise<'not-determined' | 'granted' | 'denied' | 'restricted' | 'unknown'> {
        return Promise.resolve('granted');
    }
    requestScreenCaptureAccess(): Promise<boolean> {
        return Promise.resolve(true);
    }
    getAppWindows(): Promise<INativeAppWindows> {
        return Promise.resolve({ kind: 'windows', windows: [] });
    }
    captureAppWindow(): Promise<VSBuffer | undefined> {
        return Promise.resolve(undefined);
    }
    async endAppWindowCaptureFeedback(): Promise<void> {}
    async newWindowTab(): Promise<void> {}
    async showPreviousWindowTab(): Promise<void> {}
    async showNextWindowTab(): Promise<void> {}
    async moveWindowTabToNewWindow(): Promise<void> {}
    async mergeAllWindowTabs(): Promise<void> {}
    async toggleWindowTabsBar(): Promise<void> {}
    async installShellCommand(): Promise<void> {}
    async uninstallShellCommand(): Promise<void> {}
    async notifyReady(): Promise<void> {}
    async relaunch(_options?: { addArgs?: string[] | undefined; removeArgs?: string[] | undefined }): Promise<void> {}
    async reload(): Promise<void> {}
    async closeWindow(): Promise<void> {}
    async quit(): Promise<void> {}
    async exit(_code: number): Promise<void> {}
    async setWindowAssignmentContext(_assignmentContext: string | undefined): Promise<void> {}
    async openDevTools(_options?: Partial<Electron.OpenDevToolsOptions> & INativeHostOptions): Promise<void> {}
    async toggleDevTools(): Promise<void> {}
    async stopTracing(): Promise<void> {}
    async openDevToolsWindow(_url: string): Promise<void> {}
    async openGPUInfoWindow(): Promise<void> {}
    async openContentTracingWindow(): Promise<void> {}
    resolveProxy(_url: string): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }
    resolveProxyWithPackage() {
        return Promise.resolve([]);
    }
    readProxyConfigWithPackage() {
        return asPromise(() => {
            return {
                environment: {},
                autoDetect: false,
                wpadDhcp: { state: 'unsupported' as const },
                wpadDns: { state: 'disabled' as const },
                configuredPac: { state: 'unconfigured' as const }
            };
        });
    }
    lookupAuthorization(_authInfo: AuthInfo): Promise<Credentials | undefined> {
        return Promise.resolve(undefined);
    }
    lookupKerberosAuthorization(_url: string): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }
    loadCertificates(): Promise<string[]> {
        return Promise.resolve([]);
    }
    async isPortFree() {
        return Promise.resolve(true);
    }
    findFreePort(_startPort: number, _giveUpAfter: number, _timeout: number, _stride?: number): Promise<number> {
        return Promise.resolve(-1);
    }
    readClipboardText(_type?: 'selection' | 'clipboard'): Promise<string> {
        return Promise.resolve('');
    }
    async writeClipboardText(_text: string, _type?: 'selection' | 'clipboard'): Promise<void> {}
    readClipboardFindText(): Promise<string> {
        return Promise.resolve('');
    }
    async writeClipboardFindText(_text: string): Promise<void> {}
    async writeClipboardBuffer(_format: string, _buffer: VSBuffer, _type?: 'selection' | 'clipboard'): Promise<void> {}
    async triggerPaste(_options?: INativeHostOptions): Promise<void> {}
    readImage(): Promise<Uint8Array> {
        return asPromise(() => {
            return Uint8Array.from([]);
        });
    }
    async writeImage(_data: VSBuffer): Promise<void> {}
    readClipboardBuffer(_format: string): Promise<VSBuffer> {
        return asPromise(() => {
            return VSBuffer.wrap(Uint8Array.from([]));
        });
    }
    hasClipboard(_format: string, _type?: 'selection' | 'clipboard'): Promise<boolean> {
        return Promise.resolve(false);
    }
    windowsGetStringRegKey(
        _hive: 'HKEY_CURRENT_USER' | 'HKEY_LOCAL_MACHINE' | 'HKEY_CLASSES_ROOT' | 'HKEY_USERS' | 'HKEY_CURRENT_CONFIG',
        _path: string,
        _name: string
    ): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }
    createZipFile(_zipPath: URI, _files: INativeZipFile[]): Promise<INativeZipResult> {
        return Promise.resolve({ skippedFiles: [] });
    }
    readonly onDidProgressZipFile = Event.None;
    async cancelZipFile(_operationId: string): Promise<void> {}
    profileRenderer(): Promise<never> {
        return Promise.reject(new Error());
    }
    startTracing(): Promise<void> {
        return Promise.reject(new Error());
    }
    getScreenshot(_rect?: IRectangle): Promise<VSBuffer | undefined> {
        return Promise.resolve(undefined);
    }
    uploadFileViaMobileApi(
        _token: string,
        _repoId: string,
        fileName: string,
        _fileBytes: VSBuffer,
        contentType: string
    ): Promise<{ fileName: string; assetUrl: string; contentType: string }> {
        return Promise.resolve({ fileName, assetUrl: '', contentType });
    }
    showToast(_options: IToastOptions): Promise<IToastResult> {
        return Promise.resolve({ supported: false, clicked: false });
    }
    async clearToast(_id: string): Promise<void> {}
    async clearToasts(): Promise<void> {}

    // Power APIs
    getSystemIdleState(_idleThreshold: number): Promise<SystemIdleState> {
        return Promise.resolve('unknown');
    }
    getSystemIdleTime(): Promise<number> {
        return Promise.resolve(0);
    }
    getCurrentThermalState(): Promise<ThermalState> {
        return Promise.resolve('unknown');
    }
    isOnBatteryPower(): Promise<boolean> {
        return Promise.resolve(false);
    }
    startPowerSaveBlocker(_type: PowerSaveBlockerType): Promise<number> {
        return Promise.resolve(-1);
    }
    stopPowerSaveBlocker(_id: number): Promise<boolean> {
        return Promise.resolve(false);
    }
    isPowerSaveBlockerStarted(_id: number): Promise<boolean> {
        return Promise.resolve(false);
    }
}

export class TestExtensionTipsService extends AbstractNativeExtensionTipsService {
    constructor(
        @INativeEnvironmentService environmentService: INativeEnvironmentService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IExtensionManagementService
        extensionManagementService: IExtensionManagementService,
        @IStorageService storageService: IStorageService,
        @INativeHostService nativeHostService: INativeHostService,
        @IExtensionRecommendationNotificationService
        extensionRecommendationNotificationService: IExtensionRecommendationNotificationService,
        @IFileService fileService: IFileService,
        @IProductService productService: IProductService
    ) {
        super(
            environmentService.userHome,
            nativeHostService,
            telemetryService,
            extensionManagementService,
            storageService,
            extensionRecommendationNotificationService,
            fileService,
            productService
        );
    }
}

export function workbenchInstantiationService(
    overrides?: {
        environmentService?: (instantiationService: IInstantiationService) => IEnvironmentService;
        fileService?: (instantiationService: IInstantiationService) => IFileService;
        configurationService?: (instantiationService: IInstantiationService) => TestConfigurationService;
        textFileService?: (instantiationService: IInstantiationService) => ITextFileService;
        pathService?: (instantiationService: IInstantiationService) => IPathService;
        editorService?: (instantiationService: IInstantiationService) => IEditorService;
        contextKeyService?: (instantiationService: IInstantiationService) => IContextKeyService;
        textEditorService?: (instantiationService: IInstantiationService) => ITextEditorService;
    },
    disposables = new DisposableStore()
): ITestInstantiationService {
    const instantiationService = browserWorkbenchInstantiationService(
        { workingCopyBackupService: () => disposables.add(new TestNativeWorkingCopyBackupService()), ...overrides },
        disposables
    );

    instantiationService.stub(INativeHostService, new TestNativeHostService());

    return instantiationService;
}

export class TestServiceAccessor {
    constructor(
        @ILifecycleService public lifecycleService: TestLifecycleService,
        @ITextFileService public textFileService: TestTextFileService,
        @IFilesConfigurationService
        public filesConfigurationService: TestFilesConfigurationService,
        @IWorkspaceContextService public contextService: TestContextService,
        @IModelService public modelService: ModelService,
        @IFileService public fileService: TestFileService,
        @INativeHostService public nativeHostService: TestNativeHostService,
        @IFileDialogService public fileDialogService: TestFileDialogService,
        @IWorkingCopyBackupService
        public workingCopyBackupService: TestNativeWorkingCopyBackupService,
        @IWorkingCopyService public workingCopyService: IWorkingCopyService,
        @IEditorService public editorService: IEditorService
    ) {}
}

export class TestNativeTextFileServiceWithEncodingOverrides extends NativeTextFileService {
    private _testEncoding: TestEncodingOracle | undefined;
    override get encoding(): TestEncodingOracle {
        if (!this._testEncoding) {
            this._testEncoding = this._register(this.instantiationService.createInstance(TestEncodingOracle));
        }

        return this._testEncoding;
    }
}

export class TestNativeWorkingCopyBackupService extends NativeWorkingCopyBackupService implements IDisposable {
    private backupResourceJoiners: (() => void)[];
    private discardBackupJoiners: (() => void)[];
    discardedBackups: IWorkingCopyIdentifier[];
    discardedAllBackups: boolean;
    private pendingBackupsArr: Promise<void>[];

    constructor() {
        const nativeEnvironment = new (class extends mock<INativeWorkbenchEnvironmentService>() {
            override readonly backupPath = undefined;
            override readonly userRoamingDataHome = TestEnvironmentService.userRoamingDataHome;
        })();
        const logService = new NullLogService();
        const fileService = new FileService(logService);
        const lifecycleService = new TestLifecycleService();
        super(nativeEnvironment, fileService, logService, lifecycleService);

        const inMemoryFileSystemProvider = this._register(new InMemoryFileSystemProvider());
        this._register(fileService.registerProvider(Schemas.inMemory, inMemoryFileSystemProvider));
        const uriIdentityService = this._register(new UriIdentityService(fileService));
        const userDataProfilesService = this._register(
            new UserDataProfilesService(TestEnvironmentService, fileService, uriIdentityService, logService)
        );
        this._register(
            fileService.registerProvider(
                Schemas.vscodeUserData,
                this._register(
                    new FileUserDataProvider(
                        Schemas.file,
                        inMemoryFileSystemProvider,
                        Schemas.vscodeUserData,
                        userDataProfilesService,
                        uriIdentityService,
                        logService
                    )
                )
            )
        );

        this.backupResourceJoiners = [];
        this.discardBackupJoiners = [];
        this.discardedBackups = [];
        this.pendingBackupsArr = [];
        this.discardedAllBackups = false;

        this._register(fileService);
        this._register(lifecycleService);
    }

    testGetFileService(): IFileService {
        return this.fileService;
    }

    async waitForAllBackups(): Promise<void> {
        await Promise.all(this.pendingBackupsArr);
    }

    joinBackupResource(): Promise<void> {
        return new Promise((resolve) => {
            this.backupResourceJoiners.push(resolve);
        });
    }

    override async backup(
        identifier: IWorkingCopyIdentifier,
        content?: VSBufferReadableStream | VSBufferReadable,
        versionId?: number,
        meta?: IWorkingCopyBackupMeta,
        token?: CancellationToken
    ): Promise<void> {
        const p = super.backup(identifier, content, versionId, meta, token);
        const removeFromPendingBackups = insert(this.pendingBackupsArr, p.then(undefined, undefined));

        try {
            await p;
        } finally {
            removeFromPendingBackups();
        }

        while (this.backupResourceJoiners.length) {
            this.backupResourceJoiners.pop()!();
        }
    }

    joinDiscardBackup(): Promise<void> {
        return new Promise((resolve) => {
            this.discardBackupJoiners.push(resolve);
        });
    }

    override async discardBackup(identifier: IWorkingCopyIdentifier): Promise<void> {
        await super.discardBackup(identifier);
        this.discardedBackups.push(identifier);

        while (this.discardBackupJoiners.length) {
            this.discardBackupJoiners.pop()!();
        }
    }

    override async discardBackups(filter?: { except: IWorkingCopyIdentifier[] }): Promise<void> {
        this.discardedAllBackups = true;

        return super.discardBackups(filter);
    }

    async getBackupContents(identifier: IWorkingCopyIdentifier): Promise<string> {
        const backupResource = this.toBackupResource(identifier);

        const fileContents = await this.fileService.readFile(backupResource);

        return fileContents.value.toString();
    }
}

export class TestIPCFileSystemProvider implements IFileSystemProvider {
    readonly capabilities =
        FileSystemProviderCapabilities.FileReadWrite | FileSystemProviderCapabilities.PathCaseSensitive;

    readonly onDidChangeCapabilities = Event.None;
    readonly onDidChangeFile = Event.None;

    async stat(resource: URI): Promise<IStat> {
        const { ipcRenderer } = require('electron') as typeof import('electron');
        const stats = (await ipcRenderer.invoke('vscode:statFile', resource.fsPath)) as {
            isDirectory: boolean;
            isFile: boolean;
            ctimeMs: number;
            mtimeMs: number;
            size: number;
            isReadonly: boolean;
        };
        return {
            type: stats.isDirectory ? FileType.Directory : stats.isFile ? FileType.File : FileType.Unknown,
            ctime: stats.ctimeMs,
            mtime: stats.mtimeMs,
            size: stats.size,
            permissions: stats.isReadonly ? 1 /* FilePermission.Readonly */ : undefined
        };
    }

    async readFile(resource: URI): Promise<Uint8Array> {
        const { ipcRenderer } = require('electron') as typeof import('electron');
        const result: unknown = await ipcRenderer.invoke('vscode:readFile', resource.fsPath);
        if (!(result instanceof Uint8Array)) throw new Error('Invalid file data');
        return result;
    }

    watch(_resource: URI, _opts: IWatchOptions): IDisposable {
        return { dispose: () => {} };
    }
    mkdir(_resource: URI): Promise<void> {
        throw new Error('mkdir not implemented in test provider');
    }
    readdir(_resource: URI): Promise<[string, FileType][]> {
        throw new Error('readdir not implemented in test provider');
    }
    delete(_resource: URI, _opts: IFileDeleteOptions): Promise<void> {
        throw new Error('delete not implemented in test provider');
    }
    rename(_from: URI, _to: URI, _opts: IFileOverwriteOptions): Promise<void> {
        throw new Error('rename not implemented in test provider');
    }
    writeFile(_resource: URI, _content: Uint8Array, _opts: IFileWriteOptions): Promise<void> {
        throw new Error('writeFile not implemented in test provider');
    }
    readFileStream?(
        _resource: URI,
        _opts: IFileReadStreamOptions,
        _token: CancellationToken
    ): ReadableStreamEvents<Uint8Array> {
        throw new Error('readFileStream not implemented in test provider');
    }
    open?(_resource: URI, _opts: IFileOpenOptions): Promise<number> {
        throw new Error('open not implemented in test provider');
    }
    close?(_fd: number): Promise<void> {
        throw new Error('close not implemented in test provider');
    }
    read?(_fd: number, _pos: number, _data: Uint8Array, _offset: number, _length: number): Promise<number> {
        throw new Error('read not implemented in test provider');
    }
    write?(_fd: number, _pos: number, _data: Uint8Array, _offset: number, _length: number): Promise<number> {
        throw new Error('write not implemented in test provider');
    }
}
