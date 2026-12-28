/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Increase max listeners for event emitters
import { EventEmitter } from "events";
EventEmitter.defaultMaxListeners = 100;

import { buildWebExtensions } from "../../../build/lib/extensionMedia.ts";
import * as path from "path";
import * as ext from "../../../build/lib/extensions.ts";
import * as task from "../../../build/lib/task.ts";
import * as util from "../../../build/lib/util.ts";
import {
  extensionProjectName,
  extensionProjects,
} from "../../../build/lib/extensionProjects.ts";
import { buildExtension } from "../../../build/extensions/compile.ts";

const root = path.resolve(import.meta.dirname, "../../..");

export function createExtensionTasks(tsconfigFile: string, repoRoot = root) {
  const project = path.join(repoRoot, tsconfigFile);
  const name = extensionProjectName(tsconfigFile);
  const transpileTask = task.define("transpile-extension:" + name, () =>
    buildExtension(project, "transpile"),
  );
  const compileTask = task.define("compile-extension:" + name, () =>
    buildExtension(project, "compile"),
  );
  const watchTask = task.define("watch-extension:" + name, () =>
    buildExtension(project, "watch"),
  );

  task.task(transpileTask);
  task.task(compileTask);
  task.task(watchTask);

  return { transpileTask, compileTask, watchTask };
}

const tasks = extensionProjects.map((tsconfigFile) =>
  createExtensionTasks(tsconfigFile),
);

const transpileExtensionsTask = task.define(
  "transpile-extensions",
  task.parallel(...tasks.map((t) => t.transpileTask)),
);
task.task(transpileExtensionsTask);

export const compileExtensionsTask = task.define(
  "compile-extensions",
  task.parallel(...tasks.map((t) => t.compileTask)),
);
task.task(compileExtensionsTask);

export const watchExtensionsTask = task.define(
  "watch-extensions",
  task.parallel(...tasks.map((t) => t.watchTask)),
);
task.task(watchExtensionsTask);

//#region Extension media

export const compileExtensionMediaTask = task.define(
  "compile-extension-media",
  () => ext.buildExtensionMedia(false),
);
task.task(compileExtensionMediaTask);

export const watchExtensionMedia = task.define("watch-extension-media", () =>
  ext.buildExtensionMedia(true),
);
task.task(watchExtensionMedia);

export const compileExtensionMediaBuildTask = task.define(
  "compile-extension-media-build",
  () => ext.buildExtensionMedia(false, ".build/extensions"),
);
task.task(compileExtensionMediaBuildTask);

//#endregion

//#region Azure Pipelines

/**
 * Cleans the build directory for extensions
 */
export const cleanExtensionsBuildTask = task.define(
  "clean-extensions-build",
  util.rimraf(".build/extensions"),
);

/**
 * Compiles the non-native extensions for the build
 * @note this does not clean the directory ahead of it. See {@link cleanExtensionsBuildTask} for that.
 */
export const compileNonNativeExtensionsBuildTask = task.define(
  "compile-non-native-extensions-build",
  ext.packageNonNativeExtensions,
);
task.task(compileNonNativeExtensionsBuildTask);

/**
 * Compiles the native extensions for the build
 * @note this does not clean the directory ahead of it. See {@link cleanExtensionsBuildTask} for that.
 */
export const compileNativeExtensionsBuildTask = task.define(
  "compile-native-extensions-build",
  () => ext.packageLocalExtensions(false, "native"),
);
task.task(compileNativeExtensionsBuildTask);

export const compileAllExtensionsBuildTask = task.define(
  "compile-extensions-build",
  async () =>
    (
      await import("../../../build/ci/extensions.ts")
    ).packageDesktopExtensions(),
);
task.task(compileAllExtensionsBuildTask);

//#endregion

export const compileWebExtensionsTask = task.define("compile-web", () =>
  buildWebExtensions(false),
);
task.task(compileWebExtensionsTask);

export const watchWebExtensionsTask = task.define("watch-web", () =>
  buildWebExtensions(true),
);
task.task(watchWebExtensionsTask);
