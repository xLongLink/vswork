/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { randomPort } from '@vswork/core/common/ports.js';
import * as nls from '@vswork/core/nls.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId } from '@vswork/platform/actions/common/actions.js';
import { IExtensionHostDebugService } from '@vswork/platform/debug/common/extensionHostDebug.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IProgressService, ProgressLocation } from '@vswork/platform/progress/common/progress.js';
import { IQuickInputService, IQuickPickItem } from '@vswork/platform/quickinput/common/quickInput.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';

import { ActiveEditorContext } from '../../../common/contextkeys.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { INativeWorkbenchEnvironmentService } from '../../../services/environment/electron-browser/environmentService.js';
import { ExtensionHostKind } from '../../../services/extensions/common/extensionHostKind.js';
import { IExtensionInspectInfo, IExtensionService } from '../../../services/extensions/common/extensions.js';
import { IHostService } from '../../../services/host/browser/host.js';
import { IConfig, IDebugService } from '../../debug/common/debug.js';
import { RuntimeExtensionsEditor } from './runtimeExtensionsEditor.js';

interface IExtensionHostQuickPickItem extends IQuickPickItem {
    portInfo: IExtensionInspectInfo;
}

// Shared helpers for debug actions
async function getExtensionHostPort(
    extensionService: IExtensionService,
    nativeHostService: INativeHostService,
    dialogService: IDialogService,
    productService: IProductService
): Promise<number | undefined> {
    // Try to enable the inspector on the running extension host (same as profiling does)
    // so that debugging does not require a restart. Only fall back to restarting with
    // `--inspect-extensions` if the inspector could not be enabled.
    const inspectPorts = await extensionService.getInspectPorts(ExtensionHostKind.LocalProcess, true);
    if (inspectPorts.length === 0) {
        const res = await dialogService.confirm({
            message: nls.localize('restart1', 'Debug Extensions'),
            detail: nls.localize(
                'restart2',
                "In order to debug extensions a restart is required. Do you want to restart '{0}' now?",
                productService.nameLong
            ),
            primaryButton: nls.localize({ key: 'restart3', comment: ['&& denotes a mnemonic'] }, '&&Restart')
        });
        if (res.confirmed) {
            await nativeHostService.relaunch({ addArgs: [`--inspect-extensions=${randomPort()}`] });
        }
        return undefined;
    }
    if (inspectPorts.length > 1) {
        console.warn(`There are multiple extension hosts available for debugging. Picking the first one...`);
    }
    return inspectPorts[0].port;
}

interface IRendererDebugAttach {
    readonly port: number;
    readonly webSocketUrl: string;
}

async function getRendererDebugAttach(
    extensionHostDebugService: IExtensionHostDebugService,
    windowId: number
): Promise<IRendererDebugAttach | undefined> {
    const result = await extensionHostDebugService.attachToCurrentWindowRenderer(windowId);
    if (!result.success || result.port === undefined || !result.rendererDebugAddr) {
        return undefined;
    }
    return { port: result.port, webSocketUrl: result.rendererDebugAddr };
}

export class DebugExtensionHostInDevToolsAction extends Action2 {
    constructor() {
        super({
            id: 'workbench.extensions.action.devtoolsExtensionHost',
            title: nls.localize2('openDevToolsForExtensionHost', 'Debug Extension Host In Dev Tools'),
            category: Categories.Developer,
            f1: true,
            icon: Codicon.debugStart
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        const extensionService = accessor.get(IExtensionService);
        const nativeHostService = accessor.get(INativeHostService);
        const quickInputService = accessor.get(IQuickInputService);

        const inspectPorts = await extensionService.getInspectPorts(ExtensionHostKind.LocalProcess, true);

        if (inspectPorts.length === 0) {
            console.log('[devtoolsExtensionHost] No extension host inspect ports found.');
            return;
        }

        const items: IExtensionHostQuickPickItem[] = inspectPorts
            .filter((portInfo) => portInfo.devtoolsUrl)
            .map((portInfo) => ({
                label: portInfo.devtoolsLabel ?? `${portInfo.host}:${portInfo.port}`,
                detail: `${portInfo.host}:${portInfo.port}`,
                portInfo: portInfo
            }));

        if (items.length === 1) {
            const portInfo = items[0].portInfo;
            nativeHostService.openDevToolsWindow(portInfo.devtoolsUrl!)?.catch(onUnexpectedError);
            return;
        }

        const selected = await quickInputService.pick<IExtensionHostQuickPickItem>(items, {
            placeHolder: nls.localize('selectExtensionHost', 'Pick extension host'),
            matchOnDetail: true
        });

        if (selected) {
            const portInfo = selected.portInfo;
            nativeHostService.openDevToolsWindow(portInfo.devtoolsUrl!)?.catch(onUnexpectedError);
        }
    }
}

export class DebugExtensionHostInNewWindowAction extends Action2 {
    constructor() {
        super({
            id: 'workbench.extensions.action.debugExtensionHost',
            title: nls.localize2('debugExtensionHost', 'Debug Extension Host In New Window'),
            category: Categories.Developer,
            f1: true,
            icon: Codicon.debugStart,
            menu: {
                id: MenuId.EditorTitle,
                when: ActiveEditorContext.isEqualTo(RuntimeExtensionsEditor.ID),
                group: 'navigation'
            }
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        const extensionService = accessor.get(IExtensionService);
        const nativeHostService = accessor.get(INativeHostService);
        const dialogService = accessor.get(IDialogService);
        const productService = accessor.get(IProductService);
        const instantiationService = accessor.get(IInstantiationService);
        const hostService = accessor.get(IHostService);

        const port = await getExtensionHostPort(extensionService, nativeHostService, dialogService, productService);
        if (port === undefined) {
            return;
        }

        const storage = instantiationService.createInstance(Storage);
        storage.storeDebugOnNewWindow(port);
        hostService.openWindow()?.catch(onUnexpectedError);
    }
}

export class DebugRendererInNewWindowAction extends Action2 {
    constructor() {
        super({
            id: 'workbench.action.debugRenderer',
            title: nls.localize2('debugRenderer', 'Debug Renderer In New Window'),
            category: Categories.Developer,
            f1: true
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        const extensionHostDebugService = accessor.get(IExtensionHostDebugService);
        const environmentService = accessor.get(INativeWorkbenchEnvironmentService);
        const instantiationService = accessor.get(IInstantiationService);
        const hostService = accessor.get(IHostService);

        const attach = await getRendererDebugAttach(extensionHostDebugService, environmentService.window.id);
        if (!attach) {
            return;
        }

        const storage = instantiationService.createInstance(Storage);
        storage.storeRendererDebugOnNewWindow(attach);
        // Force local window since Chrome debugging only works locally
        hostService.openWindow({ remoteAuthority: null })?.catch(onUnexpectedError);
    }
}

export class DebugExtensionHostAndRendererAction extends Action2 {
    constructor() {
        super({
            id: 'workbench.action.debugExtensionHostAndRenderer',
            title: nls.localize2('debugExtensionHostAndRenderer', 'Debug Extension Host and Renderer In New Window'),
            category: Categories.Developer,
            f1: true
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        const extensionService = accessor.get(IExtensionService);
        const nativeHostService = accessor.get(INativeHostService);
        const dialogService = accessor.get(IDialogService);
        const productService = accessor.get(IProductService);
        const extensionHostDebugService = accessor.get(IExtensionHostDebugService);
        const environmentService = accessor.get(INativeWorkbenchEnvironmentService);
        const instantiationService = accessor.get(IInstantiationService);
        const hostService = accessor.get(IHostService);

        const [extHostPort, rendererAttach] = await Promise.all([
            getExtensionHostPort(extensionService, nativeHostService, dialogService, productService),
            getRendererDebugAttach(extensionHostDebugService, environmentService.window.id)
        ]);

        if (extHostPort === undefined || !rendererAttach) {
            return;
        }

        const storage = instantiationService.createInstance(Storage);
        storage.storeDebugOnNewWindow(extHostPort);
        storage.storeRendererDebugOnNewWindow(rendererAttach);
        // Force local window since Chrome debugging only works locally
        hostService.openWindow({ remoteAuthority: null })?.catch(onUnexpectedError);
    }
}

class Storage {
    constructor(@IStorageService private readonly _storageService: IStorageService) {}

    storeDebugOnNewWindow(targetPort: number) {
        this._storageService.store(
            'debugExtensionHost.debugPort',
            targetPort,
            StorageScope.APPLICATION,
            StorageTarget.MACHINE
        );
    }

    getAndDeleteDebugPortIfSet(): number | undefined {
        const port = this._storageService.getNumber('debugExtensionHost.debugPort', StorageScope.APPLICATION);
        if (port !== undefined) {
            this._storageService.remove('debugExtensionHost.debugPort', StorageScope.APPLICATION);
        }
        return port;
    }

    storeRendererDebugOnNewWindow(attach: IRendererDebugAttach) {
        this._storageService.store(
            'debugRenderer.debugPort',
            attach.port,
            StorageScope.APPLICATION,
            StorageTarget.MACHINE
        );
        this._storageService.store(
            'debugRenderer.webSocketUrl',
            attach.webSocketUrl,
            StorageScope.APPLICATION,
            StorageTarget.MACHINE
        );
    }

    getAndDeleteRendererDebugAttachIfSet(): IRendererDebugAttach | undefined {
        const port = this._storageService.getNumber('debugRenderer.debugPort', StorageScope.APPLICATION);
        const webSocketUrl = this._storageService.get('debugRenderer.webSocketUrl', StorageScope.APPLICATION);
        if (port !== undefined) {
            this._storageService.remove('debugRenderer.debugPort', StorageScope.APPLICATION);
        }
        if (webSocketUrl) {
            this._storageService.remove('debugRenderer.webSocketUrl', StorageScope.APPLICATION);
        }
        if (port === undefined || !webSocketUrl) {
            return undefined;
        }
        return { port, webSocketUrl };
    }
}

const defaultDebugConfig = {
    trace: true,
    resolveSourceMapLocations: null,
    eagerSources: true,
    timeouts: { sourceMapMinPause: 30_000, sourceMapCumulativePause: 300_000 }
};

export class DebugExtensionsContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.debugExtensions';

    constructor(
        @IDebugService private readonly _debugService: IDebugService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @IProgressService _progressService: IProgressService
    ) {
        super();

        const storage = this._instantiationService.createInstance(Storage);
        const extHostPort = storage.getAndDeleteDebugPortIfSet();
        const rendererAttach = storage.getAndDeleteRendererDebugAttachIfSet();

        // Start both debug sessions in parallel
        const debugPromises: Promise<void>[] = [];

        if (extHostPort !== undefined) {
            debugPromises.push(
                _progressService.withProgress(
                    {
                        location: ProgressLocation.Notification,
                        title: nls.localize('debugExtensionHost.progress', 'Attaching Debugger To Extension Host')
                    },
                    async () => {
                        await this._debugService.startDebugging(undefined, {
                            type: 'node',
                            name: nls.localize('debugExtensionHost.launch.name', 'Attach Extension Host'),
                            request: 'attach',
                            port: extHostPort,
                            ...defaultDebugConfig
                        });
                    }
                )
            );
        }

        if (rendererAttach) {
            debugPromises.push(
                _progressService.withProgress(
                    {
                        location: ProgressLocation.Notification,
                        title: nls.localize('debugRenderer.progress', 'Attaching Debugger To Renderer')
                    },
                    async () => {
                        // js-debug discovers a placeholder URL, then connects with inspectUri.
                        await this._debugService.startDebugging(undefined, {
                            type: 'chrome',
                            name: nls.localize('debugRenderer.launch.name', 'Attach Renderer'),
                            request: 'attach',
                            port: rendererAttach.port,
                            inspectUri: rendererAttach.webSocketUrl,
                            ...defaultDebugConfig
                        } as IConfig);
                    }
                )
            );
        }

        Promise.all(debugPromises).catch(onUnexpectedError);
    }
}
