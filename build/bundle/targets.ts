/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { desktopWorkbenchEntryPoint } from "./bundle.ts";
import { mobileEntryPoint } from "../../src/sessions/build/mobile.ts";

export const bundleOutputs = {
  desktop: "out-vscode",
  server: "out-vscode-reh",
  "server-web": "out-vscode-reh-web",
  web: "out-vscode-web",
};

export type BundleTarget = keyof typeof bundleOutputs;
export type BuildTarget = BundleTarget | "mobile";

export function isBundleTarget(name: string): name is BundleTarget {
  return Object.hasOwn(bundleOutputs, name);
}

export function bundleDirectory(target: BundleTarget, minify: boolean) {
  return bundleOutputs[target] + (minify ? "-min" : "");
}

export function getBootstrapEntryPointsForTarget(
  target: BuildTarget,
): string[] {
  switch (target) {
    case "desktop":
      return ["main", "mainImpl", "cli", "bootstrap-fork"];
    case "server":
    case "server-web":
      return ["server-main", "server-cli", "bootstrap-fork"];
    case "web":
    case "mobile":
      return [];
    default:
      throw new Error(`Unknown target: ${String(target)}`);
  }
}

// Extension host bundles are excluded from private field mangling because they
// expose API surface to extensions where encapsulation matters.
const extensionHostEntryPoints = [
  "vs/workbench/api/node/extensionHostProcess",
  "vs/workbench/api/worker/extensionHostWorkerMain",
];

export function isExtensionHostBundle(filePath: string): boolean {
  const normalized = filePath.replaceAll("\\", "/");
  return extensionHostEntryPoints.some((ep) => normalized.endsWith(`${ep}.js`));
}

// Workers - shared between targets
const workerEntryPoints = [
  "vs/editor/common/services/editorWebWorkerMain",
  "vs/workbench/api/worker/extensionHostWorkerMain",
  "vs/workbench/contrib/notebook/common/services/notebookWebWorkerMain",
  "vs/workbench/services/languageDetection/browser/languageDetectionWebWorkerMain",
  "vs/workbench/services/search/worker/localFileSearchMain",
  "vs/workbench/contrib/output/common/outputLinkComputerMain",
  "vs/workbench/contrib/mediaPreview/browser/imageEncoderWorkerMain",
  "vs/workbench/services/textMate/browser/backgroundTokenization/worker/textMateTokenizationWorker.workerMain",
];

// Desktop-only workers (use electron-browser)
const desktopWorkerEntryPoints = [
  "vs/platform/profiling/electron-browser/profileAnalysisWorkerMain",
];

// Desktop workbench and code entry points
const desktopEntryPoints = [
  desktopWorkbenchEntryPoint,
  "vs/workbench/contrib/debug/node/telemetryApp",
  "vs/platform/files/node/watcher/watcherMain",
  "vs/platform/localTranscription/node/localTranscriptionMain",
  "vs/platform/terminal/node/ptyHostMain",
  "vs/workbench/api/node/extensionHostProcess",
];

const codeEntryPoints = [
  "vs/code/node/cliProcessMain",
  "vs/code/electron-utility/sharedProcess/sharedProcessMain",
  "vs/code/electron-browser/workbench/workbench",
];

const keyboardMapEntryPoints = [
  "vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.linux",
  "vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.darwin",
  "vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.win",
];

// Server entry points (reh)
const serverEntryPoints = [
  "vs/workbench/api/node/extensionHostProcess",
  "vs/platform/files/node/watcher/watcherMain",
  "vs/platform/terminal/node/ptyHostMain",
];

/**
 * Get entry points for a build target.
 */
export function getEntryPointsForTarget(target: BuildTarget): string[] {
  switch (target) {
    case "desktop":
      return [
        ...workerEntryPoints,
        ...desktopWorkerEntryPoints,
        ...desktopEntryPoints,
        ...codeEntryPoints,
      ];
    case "server":
      return [...serverEntryPoints];
    case "server-web":
      return [
        ...serverEntryPoints,
        ...workerEntryPoints,
        "vs/code/browser/workbench/workbench", // Includes workbench.web.main.internal.
        ...keyboardMapEntryPoints,
      ];
    case "web":
      return [
        ...workerEntryPoints,
        "vs/workbench/workbench.web.main.internal", // web workbench only (no browser shell)
        ...keyboardMapEntryPoints,
      ];
    case "mobile":
      return [
        ...workerEntryPoints,
        mobileEntryPoint,
        ...keyboardMapEntryPoints,
      ];
    default:
      throw new Error(`Unknown target: ${String(target)}`);
  }
}

/**
 * Get entry points that should bundle CSS (workbench mains).
 */
export function getCssBundleEntryPointsForTarget(
  target: BuildTarget,
): Set<string> {
  switch (target) {
    case "desktop":
      return new Set([
        desktopWorkbenchEntryPoint,
        "vs/code/electron-browser/workbench/workbench",
      ]);
    case "server":
      return new Set(); // Server has no UI
    case "server-web":
      return new Set(["vs/code/browser/workbench/workbench"]);
    case "web":
      return new Set(["vs/workbench/workbench.web.main.internal"]);
    case "mobile":
      return new Set([mobileEntryPoint]);
    default:
      throw new Error(`Unknown target: ${String(target)}`);
  }
}
