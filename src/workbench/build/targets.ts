/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mobileEntryPoint } from '@vswork/sessions/build/mobile.ts';

import { desktopWorkbenchEntryPoint } from './startup.ts';

export const bundleOutputs = {
    desktop: 'out-vscode',
    server: 'out-vscode-reh',
    'server-web': 'out-vscode-reh-web',
    web: 'out-vscode-web'
};

export type BundleTarget = keyof typeof bundleOutputs;
export type BuildTarget = BundleTarget | 'mobile';

export function isBundleTarget(name: string): name is BundleTarget {
    return Object.hasOwn(bundleOutputs, name);
}

export function bundleDirectory(target: BundleTarget, minify: boolean) {
    return bundleOutputs[target] + (minify ? '-min' : '');
}

export function getBootstrapEntryPointsForTarget(target: BuildTarget): string[] {
    switch (target) {
        case 'desktop':
            return ['main', 'mainImpl', 'cli', 'bootstrap-fork'];
        case 'server':
        case 'server-web':
            return ['server-main', 'server-cli', 'bootstrap-fork'];
        case 'web':
        case 'mobile':
            return [];
        default:
            throw new Error(`Unknown target: ${String(target)}`);
    }
}

// Extension host bundles are excluded from private field mangling because they
// expose API surface to extensions where encapsulation matters.
const extensionHostEntryPoints = [
    'vs/workbench/api/node/extensionHostProcess',
    'vs/workbench/api/worker/extensionHostWorkerMain'
];

export function isExtensionHostBundle(filePath: string): boolean {
    const normalized = filePath.replaceAll('\\', '/');
    return extensionHostEntryPoints.some((ep) => normalized.endsWith(`${ep}.js`));
}

// Workers - shared between targets
const workerEntryPoints = [
    'vs/editor/common/services/editorWebWorkerMain',
    'vs/workbench/api/worker/extensionHostWorkerMain',
    'vs/workbench/contrib/notebook/common/services/notebookWebWorkerMain',
    'vs/workbench/services/languageDetection/browser/languageDetectionWebWorkerMain',
    'vs/workbench/services/search/worker/localFileSearchMain',
    'vs/workbench/contrib/output/common/outputLinkComputerMain',
    'vs/workbench/contrib/mediaPreview/browser/imageEncoderWorkerMain',
    'vs/workbench/services/textMate/browser/backgroundTokenization/worker/textMateTokenizationWorker.workerMain'
];

const webScripts = [
    ...workerEntryPoints,
    'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.linux',
    'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.darwin',
    'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.win'
];

const serverScripts = [
    'vs/workbench/api/node/extensionHostProcess',
    'vs/platform/files/node/watcher/watcherMain',
    'vs/platform/terminal/node/ptyHostMain'
];

export const entryPoints = {
    desktop: {
        scripts: [
            ...workerEntryPoints,
            'vs/platform/profiling/electron-browser/profileAnalysisWorkerMain',
            'vs/workbench/contrib/debug/node/telemetryApp',
            'vs/platform/files/node/watcher/watcherMain',
            'vs/platform/localTranscription/node/localTranscriptionMain',
            'vs/platform/terminal/node/ptyHostMain',
            'vs/workbench/api/node/extensionHostProcess',
            'vs/code/node/cliProcessMain',
            'vs/code/electron-utility/sharedProcess/sharedProcessMain'
        ],
        workbenches: [desktopWorkbenchEntryPoint, 'vs/code/electron-browser/workbench/workbench']
    },
    server: { scripts: serverScripts, workbenches: [] },
    'server-web': { scripts: [...serverScripts, ...webScripts], workbenches: ['vs/code/browser/workbench/workbench'] },
    web: { scripts: webScripts, workbenches: ['vs/workbench/workbench.web.main.internal'] },
    mobile: { scripts: webScripts, workbenches: [mobileEntryPoint] }
} satisfies Record<BuildTarget, { scripts: string[]; workbenches: string[] }>;
