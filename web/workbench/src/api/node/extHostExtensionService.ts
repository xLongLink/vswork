/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import nodeModule from 'node:module';

import { asPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { BidirectionalMap } from '@vswork/core/common/map.js';
import { Schemas } from '@vswork/core/common/network.js';
import * as performance from '@vswork/core/common/performance.js';
import { assertType } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import type { IBunPluginBuilder } from '@vswork/core/node/bunPlugin.js';
import { markNodeCompileCacheReady } from '@vswork/core/node/nodeCompileCache.js';
import { realpathSync } from '@vswork/core/node/pfs.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';

import { createApiFactoryAndRegisterActors } from '../common/extHost.api.impl.js';
import { ExtensionActivationTimesBuilder } from '../common/extHostExtensionActivator.js';
import { AbstractExtHostExtensionService } from '../common/extHostExtensionService.js';
import { INodeModuleFactory, RequireInterceptor } from '../common/extHostRequireInterceptor.js';
import { ExtensionRuntime } from '../common/extHostTypes.js';
import { CLIServer } from './extHostCLIServer.js';
import { ExtHostConsoleForwarder } from './extHostConsoleForwarder.js';
import { ExtHostDiskFileSystemProvider } from './extHostDiskFileSystemProvider.js';
import { ExtHostDownloadService } from './extHostDownloadService.js';
import { nodeModuleHooks } from './nodeModuleHooks.js';
import { connectProxyResolver } from './proxyResolver.js';
const require = nodeModule.createRequire(import.meta.url);

class NodeModuleRequireInterceptor extends RequireInterceptor {
    private static _createDataUri(scriptContent: string): string {
        return `data:text/javascript;base64,${Buffer.from(scriptContent).toString('base64')}`;
    }

    private static _vscodeImportFnName = `_VSCODE_IMPORT_VSCODE_API`;

    private readonly _store = new DisposableStore();

    dispose(): void {
        this._store.dispose();
    }

    protected _installInterceptor(): void {
        const factories = this._factories;
        const originalLoad = nodeModuleHooks._load;
        nodeModuleHooks._load = function load(...args) {
            const [originalRequest, parent, isMain] = args;
            const request = applyAlternatives(originalRequest);
            const factory = factories.get(request);
            if (!factory) {
                return originalLoad.apply(this, args);
            }
            return factory.load(request, URI.file(realpathSync(parent.filename)), (request) =>
                originalLoad.apply(this, [request, parent, isMain])
            );
        };

        const originalLookup = nodeModuleHooks._resolveLookupPaths;
        nodeModuleHooks._resolveLookupPaths = (request: string, parent: unknown) => {
            return originalLookup.call(this, applyAlternatives(request), parent);
        };

        const originalResolveFilename = nodeModuleHooks._resolveFilename;
        nodeModuleHooks._resolveFilename = function resolveFilename(
            request: string,
            parent: unknown,
            isMain: boolean,
            options?: { paths?: string[] }
        ) {
            if (request === 'vsda' && Array.isArray(options?.paths) && options.paths.length === 0) {
                // ESM: ever since we moved to ESM, `require.main` will be `undefined` for extensions
                // Some extensions have been using `require.resolve('vsda', { paths: require.main.paths })`
                // to find the `vsda` module in our app root. To be backwards compatible with this pattern,
                // we help by filling in the `paths` array with the node modules paths of the current module.
                options.paths = nodeModuleHooks._nodeModulePaths(import.meta.dirname);
            }
            return originalResolveFilename.call(this, request, parent, isMain, options);
        };

        const applyAlternatives = (request: string) => {
            for (const alternativeModuleName of this._alternatives) {
                const alternative = alternativeModuleName(request);
                if (alternative) {
                    request = alternative;
                    break;
                }
            }
            return request;
        };

        const apiInstances = new BidirectionalMap<object, string>();
        const apiImportDataUrl = new Map<string, string>();

        // define a global function that can be used to get API instances given a random key
        Object.defineProperty(globalThis, NodeModuleRequireInterceptor._vscodeImportFnName, {
            enumerable: false,
            configurable: false,
            writable: false,
            value: (key: string) => {
                return apiInstances.getKey(key);
            }
        });

        if (process.versions.bun) {
            const bun = require('bun') as {
                plugin(plugin: { name: string; setup: (build: IBunPluginBuilder) => void }): void;
                resolveSync(path: string, from: string): string;
            };
            const namespace = 'vswork-extension-api';
            let active = true;
            this._store.add(
                toDisposable(() => {
                    active = false;
                })
            );
            bun.plugin({
                name: namespace,
                setup: (build: IBunPluginBuilder) => {
                    build.onResolve({ filter: /.*/ }, (args) => {
                        if (!active || !args.importer) {
                            return;
                        }
                        const name = applyAlternatives(args.path);
                        const factory = this._factories.get(name);
                        if (!factory) {
                            return name === args.path ? undefined : { path: bun.resolveSync(name, args.resolveDir) };
                        }
                        const instance = factory.load(name, URI.file(realpathSync(args.importer)), (request) =>
                            require(bun.resolveSync(request, args.resolveDir))
                        );
                        let key = apiInstances.get(instance);
                        if (!key) {
                            key = generateUuid();
                            apiInstances.set(instance, key);
                        }
                        return { path: key, namespace };
                    });
                    build.onLoad({ filter: /.*/, namespace }, (args) => {
                        const instance = apiInstances.getKey(args.path);
                        assertType(instance);
                        if (typeof instance !== 'function') {
                            return { loader: 'object', exports: instance };
                        }
                        return {
                            loader: 'js',
                            contents: `module.exports = globalThis.${NodeModuleRequireInterceptor._vscodeImportFnName}(${JSON.stringify(args.path)});`
                        };
                    });
                }
            });
            return;
        }

        let apiModuleFactory: INodeModuleFactory | undefined;

        const lookup = (url: string): string => {
            // Get the vscode-module factory - which is the same logic that's also used by
            // the CommonJS require interceptor
            if (!apiModuleFactory) {
                apiModuleFactory = this._factories.get('vscode');
                assertType(apiModuleFactory);
            }

            const uri = URI.parse(url);

            // Get or create the API instance. The interface is per extension and extensions are
            // looked up by the uri (e.data.url) and path containment.
            const apiInstance = apiModuleFactory.load('_not_used', uri, () => {
                throw new Error('CANNOT LOAD MODULE from here.');
            });
            let key = apiInstances.get(apiInstance);
            if (!key) {
                key = generateUuid();
                apiInstances.set(apiInstance, key);
            }

            // Create and cache a data-url which is the import script for the API instance
            let scriptDataUrlSrc = apiImportDataUrl.get(key);
            if (!scriptDataUrlSrc) {
                const jsCode = `const _vscodeInstance = globalThis.${NodeModuleRequireInterceptor._vscodeImportFnName}('${key}');\n\n${Object.keys(
                    apiInstance
                )
                    .map((name) => `export const ${name} = _vscodeInstance['${name}'];`)
                    .join('\n')}`;
                scriptDataUrlSrc = NodeModuleRequireInterceptor._createDataUri(jsCode);
                apiImportDataUrl.set(key, scriptDataUrlSrc);
            }
            return scriptDataUrlSrc;
        };
        const hooks = nodeModule.registerHooks({
            resolve: (specifier, context, nextResolve) => {
                if (specifier !== 'vscode' || !context.parentURL) {
                    return nextResolve(specifier, context);
                }
                const otherUrl = lookup(context.parentURL);
                return { url: otherUrl, shortCircuit: true };
            }
        });
        this._store.add(toDisposable(() => hooks.deregister()));
    }
}

export class ExtHostExtensionService extends AbstractExtHostExtensionService {
    readonly extensionRuntime = ExtensionRuntime.Node;

    protected async _beforeAlmostReadyToRunExtensions(): Promise<void> {
        // make sure console.log calls make it to the render
        this._instaService.createInstance(ExtHostConsoleForwarder);

        // initialize API and register actors
        const extensionApiFactory = this._instaService.invokeFunction(createApiFactoryAndRegisterActors);

        // Register Download command
        this._instaService.createInstance(ExtHostDownloadService);

        // Register CLI Server for ipc
        if (this._initData.remote.isRemote && this._initData.remote.authority) {
            const cliServer = this._instaService.createInstance(CLIServer);
            process.env['VSCODE_IPC_HOOK_CLI'] = cliServer.ipcHandlePath;
        }

        // Register local file system shortcut
        this._instaService.createInstance(ExtHostDiskFileSystemProvider);

        // Module loading tricks based on `module._load`.
        // `module._load` intercepts `require(...)`.
        // Module loading tricks based on `module.registerHooks`.
        // `module.registerHooks` is a generic interceptor that intercepts `require(...)`, `import ...`, and `import(...)`.
        await this._store
            .add(
                this._instaService.createInstance(NodeModuleRequireInterceptor, extensionApiFactory, {
                    mine: this._myRegistry,
                    all: this._globalRegistry
                })
            )
            .install();

        performance.mark('code/extHost/didInitAPI');

        // Do this when extension service exists, but extensions are not being activated yet.
        const configProvider = await this._extHostConfiguration.getConfigProvider();
        await connectProxyResolver(
            this._extHostWorkspace,
            configProvider,
            this,
            this._logService,
            this._mainThreadTelemetryProxy,
            this._initData,
            this._store
        );
        performance.mark('code/extHost/didInitProxyResolver');
    }

    protected _getEntryPoint(extensionDescription: IExtensionDescription): string | undefined {
        return extensionDescription.main;
    }

    private async _doLoadModule<T>(
        extension: IExtensionDescription | null,
        module: URI,
        activationTimesBuilder: ExtensionActivationTimesBuilder,
        mode: 'esm' | 'cjs'
    ): Promise<T> {
        if (module.scheme !== Schemas.file) {
            throw new Error(`Cannot load URI: '${module.toString()}', must be of file-scheme`);
        }
        activationTimesBuilder.codeLoadingStart();
        this._logService.trace(`ExtensionService#loadModule [${mode}] -> ${module.toString(true)}`);
        Promise.resolve(this._logService.flush()).catch(onUnexpectedError);
        const extensionId = extension?.identifier.value;
        if (extension) {
            await this._extHostLocalizationService.initializeLocalizedMessages(extension);
        }
        try {
            if (extensionId) {
                performance.mark(`code/extHost/willLoadExtensionCode/${extensionId}`);
            }
            if (mode === 'esm') {
                return <T>await import(module.toString(true));
            }
            return <T>require(module.fsPath);
        } finally {
            if (extensionId) {
                performance.mark(`code/extHost/didLoadExtensionCode/${extensionId}`);
            }
            activationTimesBuilder.codeLoadingStop();
        }
    }

    protected async _loadCommonJSModule<T>(
        extension: IExtensionDescription | null,
        module: URI,
        activationTimesBuilder: ExtensionActivationTimesBuilder
    ): Promise<T> {
        return this._doLoadModule<T>(extension, module, activationTimesBuilder, 'cjs');
    }

    protected async _loadESMModule<T>(
        extension: IExtensionDescription | null,
        module: URI,
        activationTimesBuilder: ExtensionActivationTimesBuilder
    ): Promise<T> {
        return this._doLoadModule<T>(extension, module, activationTimesBuilder, 'esm');
    }

    public $setRemoteEnvironment(env: { [key: string]: string | null }): Promise<void> {
        return asPromise(() => {
            if (!this._initData.remote.isRemote) {
                return;
            }

            for (const key in env) {
                const value = env[key];
                if (value === null) {
                    delete process.env[key];
                } else {
                    process.env[key] = value;
                }
            }
        });
    }

    protected override _onEagerExtensionsActivated(): void {
        markNodeCompileCacheReady((message) => this._logService.info(message));
    }
}
