/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SourceMapConsumer } from "source-map";
import * as fs from "fs";
import * as path from "path";
import type { BuildTarget } from "./targets.ts";
import { rewriteSourceMappingURL } from "./source-map-url.ts";
import { copyFile } from "../client/transpile.ts";

export type { BuildTarget };

// Common resources needed by all targets
const commonResourcePatterns = [
  // Tree-sitter queries
  "vs/editor/common/languages/highlights/*.scm",
  "vs/editor/common/languages/injections/*.scm",

  // Images referenced from CSS or loaded dynamically
  "vs/workbench/browser/media/code-icon.svg",
  "vs/workbench/browser/parts/editor/media/letterpress*.svg",
];

// Resources for desktop target
const desktopResourcePatterns = [
  ...commonResourcePatterns,

  // HTML
  "vs/code/electron-browser/workbench/workbench.html",
  "vs/code/electron-browser/workbench/workbench-dev.html",
  "vs/workbench/services/extensions/worker/webWorkerExtensionHostIframe.html",
  "vs/workbench/contrib/webview/browser/pre/*.html",

  // Webview pre scripts
  "vs/workbench/contrib/webview/browser/pre/*.js",

  // Shell scripts
  "vs/base/node/*.sh",
  "vs/workbench/contrib/terminal/common/scripts/*.sh",
  "vs/workbench/contrib/terminal/common/scripts/*.ps1",
  "vs/workbench/contrib/terminal/common/scripts/*.psm1",
  "vs/workbench/contrib/terminal/common/scripts/*.fish",
  "vs/workbench/contrib/terminal/common/scripts/*.zsh",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/*.psd1",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/*.psm1",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/*.dll",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/*.ps1xml",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/net6plus/*.dll",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/netstd/*.dll",
  "vs/workbench/contrib/externalTerminal/**/*.scpt",

  // Media - audio
  "vs/platform/accessibilitySignal/browser/media/*.mp3",

  // Media - images
  "vs/workbench/contrib/welcomeGettingStarted/common/media/**/*.svg",
  "vs/workbench/contrib/welcomeGettingStarted/common/media/**/*.png",
  "vs/workbench/contrib/extensions/browser/media/{theme-icon.png,language-icon.svg}",
  "vs/workbench/services/extensionManagement/common/media/*.svg",
  "vs/workbench/services/extensionManagement/common/media/*.png",
  "vs/workbench/browser/parts/editor/media/*.png",
  "vs/workbench/contrib/debug/browser/media/*.png",
];

// Resources for server target (minimal - no UI)
const serverResourcePatterns = [
  // Shell scripts for process monitoring
  "vs/base/node/cpuUsage.sh",
  "vs/base/node/ps.sh",

  // Docker CLI for Apple's container CLI

  // External Terminal
  "vs/workbench/contrib/externalTerminal/**/*.scpt",

  // Terminal shell integration
  "vs/workbench/contrib/terminal/common/scripts/shellIntegration.ps1",
  "vs/workbench/contrib/terminal/common/scripts/CodeTabExpansion.psm1",
  "vs/workbench/contrib/terminal/common/scripts/GitTabExpansion.psm1",
  "vs/workbench/contrib/terminal/common/scripts/shellIntegration-bash.sh",
  "vs/workbench/contrib/terminal/common/scripts/shellIntegration-env.zsh",
  "vs/workbench/contrib/terminal/common/scripts/shellIntegration-profile.zsh",
  "vs/workbench/contrib/terminal/common/scripts/shellIntegration-rc.zsh",
  "vs/workbench/contrib/terminal/common/scripts/shellIntegration-login.zsh",
  "vs/workbench/contrib/terminal/common/scripts/shellIntegration.fish",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/*.psd1",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/*.psm1",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/*.dll",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/*.ps1xml",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/net6plus/*.dll",
  "vs/workbench/contrib/terminal/common/scripts/psreadline/netstd/*.dll",
];

// Resources for server-web target (server + web UI)
const serverWebResourcePatterns = [
  ...serverResourcePatterns,
  ...commonResourcePatterns,

  // Web HTML
  "vs/code/browser/workbench/workbench.html",
  "vs/code/browser/workbench/workbench-dev.html",
  "vs/code/browser/workbench/callback.html",
  "vs/workbench/services/extensions/worker/webWorkerExtensionHostIframe.html",
  "vs/workbench/contrib/webview/browser/pre/*.html",

  // Webview pre scripts
  "vs/workbench/contrib/webview/browser/pre/*.js",

  // Media - audio
  "vs/platform/accessibilitySignal/browser/media/*.mp3",

  // Media - images
  "vs/workbench/contrib/welcomeGettingStarted/common/media/**/*.svg",
  "vs/workbench/contrib/welcomeGettingStarted/common/media/**/*.png",
  "vs/workbench/contrib/extensions/browser/media/*.svg",
  "vs/workbench/contrib/extensions/browser/media/*.png",
  "vs/workbench/services/extensionManagement/common/media/*.svg",
  "vs/workbench/services/extensionManagement/common/media/*.png",
];

// Resources for standalone web target (browser-only, no server)
const webResourcePatterns = [
  ...commonResourcePatterns,

  // Web HTML
  "vs/code/browser/workbench/workbench.html",
  "vs/code/browser/workbench/workbench-dev.html",
  "vs/code/browser/workbench/callback.html",
  "vs/workbench/services/extensions/worker/webWorkerExtensionHostIframe.html",
  "vs/workbench/contrib/webview/browser/pre/*.html",

  // Webview pre scripts
  "vs/workbench/contrib/webview/browser/pre/*.js",

  // Media - audio
  "vs/platform/accessibilitySignal/browser/media/*.mp3",

  // Media - images
  "vs/workbench/contrib/welcomeGettingStarted/common/media/**/*.svg",
  "vs/workbench/contrib/welcomeGettingStarted/common/media/**/*.png",
  "vs/workbench/contrib/extensions/browser/media/*.svg",
  "vs/workbench/contrib/extensions/browser/media/*.png",
  "vs/workbench/services/extensionManagement/common/media/*.svg",
  "vs/workbench/services/extensionManagement/common/media/*.png",
];

const mobileResourcePatterns = [
  "vs/editor/common/languages/highlights/*.scm",
  "vs/editor/common/languages/injections/*.scm",
  "vs/workbench/browser/media/code-icon.svg",
  "vs/workbench/browser/parts/editor/media/letterpress*.svg",
  "vs/workbench/contrib/chat/browser/widget/media/chatPet/**/*.{gif,png}",
  "vs/sessions/contrib/chat/browser/media/*.svg",
  "vs/sessions/contrib/welcome/browser/media/themePreviews/*.svg",
  "vs/workbench/services/extensions/worker/webWorkerExtensionHostIframe.html",
  "vs/workbench/contrib/webview/browser/pre/*.html",
  "vs/workbench/contrib/webview/browser/pre/*.js",
  "vs/platform/accessibilitySignal/browser/media/*.mp3",
  "vs/workbench/contrib/agentsVoice/browser/media/*.mp3",
  "vs/workbench/services/extensionManagement/common/media/*.{svg,png}",
  "vs/workbench/contrib/extensions/browser/media/*.{svg,png}",
];

function getResourcePatternsForTarget(target: BuildTarget): string[] {
  switch (target) {
    case "desktop":
      return desktopResourcePatterns;
    case "server":
      return serverResourcePatterns;
    case "server-web":
      return serverWebResourcePatterns;
    case "web":
      return webResourcePatterns;
    case "mobile":
      return mobileResourcePatterns;
    default:
      throw new Error(`Unknown target: ${target}`);
  }
}

export async function getResourcePaths(
  srcDir: string,
  target: BuildTarget,
): Promise<string[]> {
  return fs
    .globSync(getResourcePatternsForTarget(target), {
      cwd: srcDir,
      exclude: ["**/test/**", "**/*-dev.html"],
      withFileTypes: true,
    })
    .filter((file) => file.isFile())
    .map((file) =>
      path
        .relative(srcDir, path.join(file.parentPath, file.name))
        .replaceAll("\\", "/"),
    )
    .sort();
}

/**
 * Copies curated production resources, minifying JavaScript only when requested.
 * Bundled/generated outputs and development copies never pass through this stage.
 */
export async function copyResources(
  srcDir: string,
  outDir: string,
  target: BuildTarget,
  minify: boolean,
  sourceMapBaseUrl?: string,
): Promise<void> {
  console.log(`[resources] Copying to ${outDir} for target '${target}'...`);
  const files = await getResourcePaths(srcDir, target);
  for (const file of files) {
    try {
      const srcPath = path.resolve(srcDir, file);
      const destPath = path.resolve(outDir, file);
      if (minify && /\.(?:cjs|mjs|js)$/.test(file)) {
        await minifyJavaScriptResource(
          srcPath,
          destPath,
          file,
          sourceMapBaseUrl,
        );
      } else {
        await copyFile(srcPath, destPath);
      }
    } catch (error) {
      throw new Error(
        `[resources] Failed to process '${file}': ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }
  console.log(`[resources] Copied ${files.length} files`);
}

async function minifyJavaScriptResource(
  srcPath: string,
  destPath: string,
  relativePath: string,
  sourceMapBaseUrl?: string,
): Promise<void> {
  const source = await fs.promises.readFile(srcPath, "utf8");
  const header = source.match(
    /^\s*(?:#![^\n]*\n\s*)?(?<header>\/\*[\s\S]*?\*\/)/,
  )?.groups?.header;
  // The standard source copyright header is not a legal comment.
  const banner =
    header &&
    /\b(?:copyright|license[ds]?)\b/i.test(header) &&
    !/^\/\*!|@license\b|@preserve\b/.test(header)
      ? [`--banner=${header}`]
      : [];

  // Bun silently ignores unreadable input maps. Validate them before writing output.
  const reference = source.match(
    /(?:\/\/|\/\*)[#@]\s*sourceMappingURL=([^\s*]+)\s*(?:\*\/)?\s*$/,
  )?.[1];
  if (reference) {
    const inline =
      /^data:application\/json(?:;charset=[^;,]+)?;base64,(.*)$/i.exec(
        reference,
      );
    if (!inline && /^[a-z][\w+.-]*:/i.test(reference)) {
      throw new Error("Unsupported source map URL");
    }
    const data = inline
      ? Buffer.from(inline[1], "base64").toString()
      : await fs.promises.readFile(
          path.resolve(path.dirname(srcPath), reference),
          "utf8",
        );
    new SourceMapConsumer(JSON.parse(data)).eachMapping(() => {});
  }

  // The CLI's --no-bundle preserves classic script globals and CommonJS wrapper semantics.
  await Bun.$`${process.execPath} build --no-bundle --minify --legal-comments=inline --input-sourcemaps --sourcemap=linked ${banner} --outfile=${destPath} ${srcPath}`.quiet();
  if (sourceMapBaseUrl) {
    const output = await Bun.file(destPath).text();
    await Bun.write(
      destPath,
      rewriteSourceMappingURL(
        output,
        relativePath,
        sourceMapBaseUrl.replace(/\/$/, ""),
      ),
    );
  }
}
