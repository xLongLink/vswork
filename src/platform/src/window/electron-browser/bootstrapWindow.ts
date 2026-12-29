/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IMainWindowSandboxGlobals } from '@vswork/core/parts/sandbox/electron-browser/globals.js';

import type { INativeWindowConfiguration } from '../common/window.js';

// This module runs before the CSS import map and localization are installed.
export const preloadGlobals = (window as unknown as { vscode: IMainWindowSandboxGlobals }).vscode;
const safeProcess = preloadGlobals.process;

interface IDesktopMain {
    main(configuration: INativeWindowConfiguration): Promise<void>;
}

export async function bootstrapWindow(
    showSplash: (configuration: INativeWindowConfiguration) => void,
    importMain: (baseUrl: URL | undefined) => Promise<IDesktopMain>
): Promise<void> {
    const configuration = await resolveWindowConfiguration();
    showSplash(configuration);
    Object.defineProperty(window, 'vscodeWindowId', { get: () => configuration.windowId });

    // Warm up canvas while the main module loads.
    window.requestIdleCallback(
        () => {
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            context?.clearRect(0, 0, canvas.width, canvas.height);
            canvas.remove();
        },
        { timeout: 50 }
    );
    performance.mark('code/willLoadWorkbenchMain');

    const isDev = !!safeProcess.env.VSCODE_DEV;
    const isExtensionDevelopment =
        Array.isArray(configuration.extensionDevelopmentPath) && configuration.extensionDevelopmentPath.length > 0;
    const removeKeybindings = isDev || isExtensionDevelopment ? registerDeveloperKeybindings() : undefined;
    setupNLS(configuration);
    const baseUrl = getBaseUrl(configuration.appRoot, isDev);
    globalThis._VSCODE_FILE_ROOT = baseUrl.toString();
    globalThis._VSCODE_PRODUCT_JSON = { ...configuration.product };
    setupCSSImportMaps(configuration, baseUrl);

    let result: IDesktopMain;
    try {
        result = await importMain(isDev && globalThis._VSCODE_USE_RELATIVE_IMPORTS ? undefined : baseUrl);
        removeKeybindings?.();
    } catch (error) {
        const isTest =
            typeof configuration.extensionTestsPath === 'string' || configuration['enable-smoke-test-driver'] === true;
        onUnexpectedError(error, !!removeKeybindings && !isTest);
        throw error;
    }

    performance.mark('code/didLoadWorkbenchMain');
    await result.main(configuration);
}

async function resolveWindowConfiguration(): Promise<INativeWindowConfiguration> {
    const timeout = setTimeout(() => {
        console.error(
            `[resolve window config] Could not resolve window configuration within 10 seconds, but will continue to wait...`
        );
    }, 10000);
    performance.mark('code/willWaitForWindowConfig');
    const configuration = (await preloadGlobals.context.resolveConfiguration()) as INativeWindowConfiguration;
    performance.mark('code/didWaitForWindowConfig');
    clearTimeout(timeout);
    return configuration;
}

function registerDeveloperKeybindings(): () => void {
    const ipcRenderer = preloadGlobals.ipcRenderer;

    const extractKey = function (e: KeyboardEvent) {
        return [
            e.ctrlKey ? 'ctrl-' : '',
            e.metaKey ? 'meta-' : '',
            e.altKey ? 'alt-' : '',
            e.shiftKey ? 'shift-' : '',
            e.keyCode
        ].join('');
    };

    // Devtools & reload support
    const TOGGLE_DEV_TOOLS_KB = safeProcess.platform === 'darwin' ? 'meta-alt-73' : 'ctrl-shift-73'; // mac: Cmd-Alt-I, rest: Ctrl-Shift-I
    const TOGGLE_DEV_TOOLS_KB_ALT = '123'; // F12
    const RELOAD_KB = safeProcess.platform === 'darwin' ? 'meta-82' : 'ctrl-82'; // mac: Cmd-R, rest: Ctrl-R

    const listener = (e: KeyboardEvent) => {
        const key = extractKey(e);
        if (key === TOGGLE_DEV_TOOLS_KB || key === TOGGLE_DEV_TOOLS_KB_ALT) {
            ipcRenderer.send('vscode:toggleDevTools');
        } else if (key === RELOAD_KB) {
            ipcRenderer.send('vscode:reloadWindow');
        }
    };

    window.addEventListener('keydown', listener);

    return () => window.removeEventListener('keydown', listener);
}

function setupNLS(configuration: INativeWindowConfiguration): void {
    globalThis._VSCODE_NLS_MESSAGES = configuration.nls.messages;
    globalThis._VSCODE_NLS_LANGUAGE = configuration.nls.language;

    let language = configuration.nls.language || 'en';
    if (language === 'zh-tw') {
        language = 'zh-Hant';
    } else if (language === 'zh-cn') {
        language = 'zh-Hans';
    }

    window.document.documentElement.setAttribute('lang', language);
}

function onUnexpectedError(error: unknown, showDevtoolsOnError: boolean): void {
    if (showDevtoolsOnError) {
        const ipcRenderer = preloadGlobals.ipcRenderer;
        ipcRenderer.send('vscode:openDevTools');
    }

    console.error(`[uncaught exception]: ${String(error)}`);

    if (error instanceof Error && error.stack) {
        console.error(error.stack);
    }
}

function getBaseUrl(appRoot: string, isDev: boolean): URL {
    let pathName = appRoot.replace(/\\/g, '/');
    if (pathName.length > 0 && pathName.charAt(0) !== '/') {
        pathName = `/${pathName}`;
    }

    // Windows UNC paths already include an authority.
    const authority = safeProcess.platform === 'win32' && pathName.startsWith('//') ? '' : '//vscode-app';
    const output = isDev ? '.build/out' : 'out';
    return new URL(`vscode-file:${authority}${encodeURI(pathName).replace(/#/g, '%23')}/${output}/`);
}

function setupCSSImportMaps(configuration: INativeWindowConfiguration, baseUrl: URL) {
    // DEV ---------------------------------------------------------------------------------------
    // DEV: This is for development and enables loading CSS via import-statements via import-maps.
    // DEV: For each CSS modules that we have we defined an entry in the import map that maps to
    // DEV: a blob URL that loads the CSS via a dynamic @import-rule.
    // DEV ---------------------------------------------------------------------------------------

    if (globalThis._VSCODE_DISABLE_CSS_IMPORT_MAP) {
        return; // disabled in certain development setups
    }

    if (Array.isArray(configuration.cssModules) && configuration.cssModules.length > 0) {
        performance.mark('code/willAddCssLoader');

        globalThis._VSCODE_CSS_LOAD = function (url) {
            const link = document.createElement('link');
            link.setAttribute('rel', 'stylesheet');
            link.setAttribute('type', 'text/css');
            link.setAttribute('href', url);

            window.document.head.appendChild(link);
        };

        const importMap: { imports: Record<string, string> } = { imports: {} };
        for (const cssModule of configuration.cssModules) {
            const cssUrl = new URL(cssModule, baseUrl).href;
            const jsSrc = `globalThis._VSCODE_CSS_LOAD('${cssUrl}');\n`;
            const blob = new Blob([jsSrc], { type: 'application/javascript' });
            importMap.imports[cssUrl] = URL.createObjectURL(blob);
        }

        const ttp = window.trustedTypes?.createPolicy('vscode-bootstrapImportMap', {
            createScript(value) {
                return value;
            }
        });
        const importMapSrc = JSON.stringify(importMap, undefined, 2);
        const importMapScript = document.createElement('script');
        importMapScript.type = 'importmap';
        importMapScript.setAttribute('nonce', '0c6a828f1297');
        Object.assign(importMapScript, { textContent: ttp?.createScript(importMapSrc) ?? importMapSrc });
        window.document.head.appendChild(importMapScript);

        performance.mark('code/didAddCssLoader');
    }
}
