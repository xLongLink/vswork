/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFiles, writeFiles } from "../../../build/lib/buildFiles.ts";
import { filter } from "../../../build/lib/fileTransforms.ts";
import * as path from "path";
import * as task from "../../../build/lib/task.ts";
import * as util from "../../../build/lib/util.ts";
import { extractElectron } from "../../../build/lib/electron.ts";
import * as deps from "../../../build/lib/dependencies.ts";
import { existsSync, readdirSync } from "fs";

const root = path.resolve(import.meta.dirname, "../../..");

const BUILD_TARGETS = [
  { platform: "win32", arch: "x64" },
  { platform: "win32", arch: "arm64" },
  { platform: "darwin", arch: null, opts: { stats: true } },
  { platform: "linux", arch: "x64" },
  { platform: "linux", arch: "armhf" },
  { platform: "linux", arch: "arm64" },
];

// The following files do not have PDBs downloaded for them during the download symbols process.
const excludedCheckList = ["d3dcompiler_47.dll", "dxil.dll", "dxcompiler.dll"];

BUILD_TARGETS.forEach((buildTarget) => {
  const dashed = (str: string | null) => (str ? `-${str}` : ``);
  const platform = buildTarget.platform;
  const arch = buildTarget.arch;

  const destinationExe = path.join(
    path.dirname(root),
    "scanbin",
    `VSCode${dashed(platform)}${dashed(arch)}`,
    "bin",
  );
  const destinationPdb = path.join(
    path.dirname(root),
    "scanbin",
    `VSCode${dashed(platform)}${dashed(arch)}`,
    "pdb",
  );

  const tasks: task.Task[] = [];

  // removal tasks
  tasks.push(util.rimraf(destinationExe), util.rimraf(destinationPdb));

  // electron
  tasks.push(() => extractElectron(destinationExe, platform, arch ?? "x64"));

  // pdbs for windows
  if (platform === "win32") {
    tasks.push(
      () => extractElectron(destinationPdb, platform, arch!, "pdb"),
      () => confirmPdbsExist(destinationExe, destinationPdb),
    );
  }

  if (platform === "linux") {
    tasks.push(() =>
      extractElectron(destinationPdb, platform, arch!, "symbols"),
    );
  }

  // node modules
  tasks.push(nodeModules(destinationExe, destinationPdb, platform));

  const setupSymbolsTask = task.define(
    `vscode-symbols${dashed(platform)}${dashed(arch)}`,
    task.series(...tasks),
  );

  task.task(setupSymbolsTask);
});

/**
 * Returns the files of the production dependencies, at their packaged paths.
 */
function getProductionDependencyFiles(): NodeJS.ReadWriteStream {
  const productionDependencies = deps.getProductionDependencies(root);
  const sources = productionDependencies
    .map((d) => path.relative(root, d.source))
    .map((d) => [`${d}/**`, `!${d}/**/{test,tests}/**`])
    .flat();
  return readFiles(sources, { base: ".", dot: true }).pipe(
    deps.toPackagedLayout(productionDependencies),
  );
}

function nodeModules(
  destinationExe: string,
  destinationPdb: string,
  platform: string,
) {
  const exe = () => {
    return getProductionDependencyFiles()
      .pipe(
        filter([
          "**/*.node",
          // Exclude these paths.
          // We don't build the prebuilt node files so we don't scan them
          "!**/prebuilds/**/*.node",
        ]),
      )
      .pipe(writeFiles(destinationExe));
  };

  if (platform === "win32" || platform === "linux") {
    const pdb = () => {
      return getProductionDependencyFiles()
        .pipe(filter(platform === "win32" ? "**/*.pdb" : "**/*.sym"))
        .pipe(writeFiles(destinationPdb));
    };

    return task.parallel(exe, pdb);
  }

  return exe;
}

function confirmPdbsExist(destinationExe: string, destinationPdb: string) {
  readdirSync(destinationExe).forEach((file) => {
    if (excludedCheckList.includes(file)) {
      return;
    }

    if (file.endsWith(".dll") || file.endsWith(".exe")) {
      const pdb = `${file}.pdb`;
      if (!existsSync(path.join(destinationPdb, pdb))) {
        throw new Error(
          `Missing pdb file for ${file}. Tried searching for ${pdb} in ${destinationPdb}.`,
        );
      }
    }
  });
  return Promise.resolve();
}
