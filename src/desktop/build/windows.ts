/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { updateExecutableIcon } from "../../../build/lib/win32Resources.ts";
import { readFiles, writeFiles } from "../../../build/lib/buildFiles.ts";
import pkg from "../../../package.json" with { type: "json" };
import product from "../../../product.json" with { type: "json" };
import { getVersion } from "../../../build/lib/getVersion.ts";
import * as task from "../../../build/lib/task.ts";
import * as util from "../../../build/lib/util.ts";

import { createRequire } from "module";
const require = createRequire(import.meta.url);

const repoPath = path.resolve(import.meta.dirname, "../../..");
const commit = getVersion(repoPath);
const buildPath = (arch: string) =>
  path.join(path.dirname(repoPath), `VSCode-win32-${arch}`);
const setupDir = (arch: string, target: string) =>
  path.join(repoPath, ".build", `win32-${arch}`, `${target}-setup`);
const innoSetupPath = path.join(
  path.dirname(path.dirname(require.resolve("innosetup"))),
  "bin",
  "ISCC.exe",
);
const signWin32Path = path.join(
  repoPath,
  "build",
  "lib",
  "signing",
  "sign-win32.ts",
);

async function packageInnoSetup(
  iss: string,
  definitions: Record<string, unknown>,
) {
  if (process.argv.some((arg) => arg === "--debug-inno")) {
    definitions.Debug = "true";
  }

  if (process.argv.some((arg) => arg === "--sign")) {
    definitions.Sign = "true";
  }

  const keys = Object.keys(definitions);

  keys.forEach((key) =>
    assert(
      typeof definitions[key] === "string",
      `Missing value for '${key}' in Inno Setup package step`,
    ),
  );

  const defs = keys.map((key) => `/d${key}=${definitions[key]}`);
  const args = [iss, ...defs, `/sesrp=bun $q${signWin32Path}$q $f`];

  const code = await Bun.spawn([innoSetupPath, ...args], {
    stdio: ["ignore", "inherit", "inherit"],
  }).exited;
  if (code !== 0) {
    throw new Error(`InnoSetup returned exit code: ${code}`);
  }
}

function buildWin32Setup(arch: string, target: string) {
  if (target !== "system" && target !== "user") {
    throw new Error("Invalid setup target");
  }

  return () => {
    const x64AppId =
      target === "system" ? product.win32x64AppId : product.win32x64UserAppId;
    const arm64AppId =
      target === "system"
        ? product.win32arm64AppId
        : product.win32arm64UserAppId;

    const sourcePath = buildPath(arch);
    const outputPath = setupDir(arch, target);
    fs.mkdirSync(outputPath, { recursive: true });

    const quality =
      (product as typeof product & { quality?: string }).quality || "dev";
    const useVersionedUpdate = (
      product as typeof product & { win32VersionedUpdate?: boolean }
    )?.win32VersionedUpdate;
    const versionedResourcesFolder = useVersionedUpdate
      ? commit!.substring(0, 10)
      : "";
    const issPath = path.join(
      import.meta.dirname,
      "../packaging",
      "win32",
      "code.iss",
    );
    const productJsonRelativePath = path.join(
      versionedResourcesFolder,
      "resources/app/product.json",
    );
    const originalProductJsonPath = path.join(
      sourcePath,
      productJsonRelativePath,
    );
    const productJsonPath = path.join(outputPath, "product.json");
    const productJson = JSON.parse(
      fs.readFileSync(originalProductJsonPath, "utf8"),
    );
    productJson.target = target;

    const definitions: Record<string, unknown> = {
      NameLong: product.nameLong,
      NameShort: product.nameShort,
      DirName: product.win32DirName,
      Version: pkg.version,
      RawVersion: pkg.version.replace(/-\w+$/, ""),
      Commit: commit,
      NameVersion:
        product.win32NameVersion + (target === "user" ? " (User)" : ""),
      ExeBasename: product.nameShort,
      RegValueName: product.win32RegValueName,
      ShellNameShort: product.win32ShellNameShort,
      AppMutex: product.win32MutexName,
      TunnelMutex: product.win32TunnelMutex,
      TunnelServiceMutex: product.win32TunnelServiceMutex,
      TunnelApplicationName: product.tunnelApplicationName,
      ApplicationName: product.applicationName,
      Arch: arch,
      AppId: { x64: x64AppId, arm64: arm64AppId }[arch],
      IncompatibleTargetAppId: {
        x64: product.win32x64AppId,
        arm64: product.win32arm64AppId,
      }[arch],
      AppUserId: product.win32AppUserModelId,
      ArchitecturesAllowed: { x64: "x64", arm64: "arm64" }[arch],
      ArchitecturesInstallIn64BitMode: { x64: "x64", arm64: "arm64" }[arch],
      SourceDir: sourcePath,
      RepoDir: repoPath,
      OutputDir: outputPath,
      InstallTarget: target,
      ProductJsonRelativePath: productJsonRelativePath,
      ProductJsonPath: productJsonPath,
      VersionedResourcesFolder: versionedResourcesFolder,
      Quality: quality,
    };

    if (quality === "stable" || quality === "insider") {
      definitions.AppxPackage = `${quality === "stable" ? "code" : "code_insider"}_${arch}.appx`;
      definitions.AppxPackageDll = `${quality === "stable" ? "code" : "code_insider"}_explorer_command_${arch}.dll`;
      definitions.AppxPackageName = `${product.win32AppUserModelId}`;
      const ctxMenu = (
        product as { win32ContextMenu?: Record<string, { clsid: string }> }
      ).win32ContextMenu;
      if (ctxMenu && ctxMenu[arch]) {
        definitions.FileExplorerContextMenuCLSID = ctxMenu[arch].clsid;
      }
    }

    fs.writeFileSync(
      productJsonPath,
      JSON.stringify(productJson, undefined, "\t"),
    );

    return packageInnoSetup(issPath, definitions);
  };
}

function defineWin32SetupTasks(arch: string, target: string) {
  const cleanTask = util.rimraf(setupDir(arch, target));
  task.task(
    task.define(
      `vscode-win32-${arch}-${target}-setup`,
      task.series(cleanTask, buildWin32Setup(arch, target)),
    ),
  );
}

defineWin32SetupTasks("x64", "system");
defineWin32SetupTasks("arm64", "system");
defineWin32SetupTasks("x64", "user");
defineWin32SetupTasks("arm64", "user");

function copyInnoUpdater(arch: string) {
  return () => {
    return readFiles(
      "src/desktop/packaging/win32/{inno_updater.exe,vcruntime140.dll}",
      { base: "src/desktop/packaging/win32" },
    ).pipe(writeFiles(path.join(buildPath(arch), "tools")));
  };
}

function updateIcon(executablePath: string) {
  return () =>
    updateExecutableIcon(
      executablePath,
      path.join(repoPath, "src", "resources", "win32", "code.ico"),
    );
}

task.task(
  task.define(
    "vscode-win32-x64-inno-updater",
    task.series(
      copyInnoUpdater("x64"),
      updateIcon(path.join(buildPath("x64"), "tools", "inno_updater.exe")),
    ),
  ),
);
task.task(
  task.define(
    "vscode-win32-arm64-inno-updater",
    task.series(
      copyInnoUpdater("arm64"),
      updateIcon(path.join(buildPath("arm64"), "tools", "inno_updater.exe")),
    ),
  ),
);
