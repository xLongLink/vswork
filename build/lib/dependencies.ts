/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { through } from "./streams.ts";
import fs from "fs";
import path from "path";
import { BuildFile } from "./buildFiles.ts";
import { createRequire } from "node:module";

const root = fs.realpathSync(path.resolve(import.meta.dirname, "../.."));

export function moduleIgnorePatterns(rulePath: string) {
  const rules = fs
    .readFileSync(rulePath, "utf8")
    .split(/\r?\n/g)
    .map((line) => line.trim())
    .filter((line) => line && !/^#/.test(line));

  const excludes = rules
    .filter((line) => !/^!/.test(line))
    .map((line) => `!**/node_modules/${line}`);
  const includes = rules
    .filter((line) => /^!/.test(line))
    .map((line) => `**/node_modules/${line.substr(1)}`);
  return { excludes, includes };
}

export interface IProductionDependency {
  readonly folder: string;
  readonly source: string;
}

function installedDependencies(project: string): IProductionDependency[] {
  const result = new Map<string, IProductionDependency>();
  const queue = [{ source: project, folder: project }];
  for (const { source, folder } of queue) {
    const file = path.join(source, "package.json");
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    const locations = createRequire(file)
      .resolve.paths("package")!
      .filter(
        (dir) =>
          dir.startsWith(project + path.sep) || dir.startsWith(root + path.sep),
      );
    const packaged = createRequire(
      path.join(folder, "package.json"),
    ).resolve.paths("package")!;
    for (const name of Object.keys({
      ...manifest.dependencies,
      ...manifest.optionalDependencies,
    })) {
      const location = locations
        .map((dir) => path.join(dir, name))
        .find((dir) => fs.existsSync(path.join(dir, "package.json")));
      if (!location) {
        if (Object.hasOwn(manifest.optionalDependencies ?? {}, name)) {
          continue;
        }
        throw new Error(`Missing dependency ${name} of ${file}`);
      }
      const dependency = fs.realpathSync(location);
      const top = path.join(project, "node_modules", name);
      const visible = packaged
        .map((dir) => result.get(path.join(dir, name)))
        .find(Boolean);
      if (visible?.source === dependency) {
        continue;
      }
      if (
        visible &&
        packaged.some(
          (dir) => result.get(path.dirname(dir))?.source === dependency,
        )
      ) {
        throw new Error(`Cannot package cyclic dependency ${name} of ${file}`);
      }
      const destination = visible
        ? path.join(folder, "node_modules", name)
        : top;
      const item = { folder: destination, source: dependency };
      result.set(destination, item);
      queue.push(item);
    }
  }
  return [...result.values()].sort((a, b) => a.folder.localeCompare(b.folder));
}

/**
 * Returns the folders of the distro's npm dependencies copied into `folder`: each dependency of the distro folder's `package.json`, at
 * `folder/node_modules/<name>`, where the product loads it from. Only the copies that exist are
 * returned. The distro folder's own `node_modules` is not needed: CI's node_modules caches don't
 * contain `.build`, so after a cache hit only the copies are there.
 */
export function getMixedInDistroDependencies(
  folder: string,
  distroFolder: string,
): string[] {
  const packageJsonPath = path.join(distroFolder, "package.json");
  if (!fs.existsSync(packageJsonPath)) {
    return [];
  }
  const dependencies: Record<string, string> =
    JSON.parse(fs.readFileSync(packageJsonPath, "utf8")).dependencies ?? {};
  return Object.keys(dependencies)
    .map((name) => path.join(folder, "node_modules", name))
    .filter((dependency) => fs.existsSync(dependency));
}

/**
 * Returns the production dependencies of the project in `folderPath`: each package with the folder
 * where the product ships it and the folder that holds its files (see {@link IProductionDependency}).
 * Read the files from `source` and move them to `folder` with {@link toPackagedLayout}.
 */
export function getProductionDependencies(
  folderPath: string,
): IProductionDependency[] {
  const realFolderPath = fs.realpathSync(folderPath);
  const result = installedDependencies(realFolderPath);
  // Account for distro npm dependencies. The lockfile doesn't know them, so they are taken from
  // where the mixin put them (npm listed them there as extraneous packages).
  const relativeFolderPath = path
    .relative(root, realFolderPath)
    .split(path.sep)
    .join("/");
  const distroPath =
    relativeFolderPath === "build/runtimes/server"
      ? "remote"
      : relativeFolderPath === "build/runtimes/web"
        ? "remote/web"
        : relativeFolderPath;
  const distroFolderPath = `${root}/.build/distro/npm/${distroPath}`;
  for (const folder of getMixedInDistroDependencies(
    realFolderPath,
    distroFolderPath,
  )) {
    if (!result.some((dependency) => dependency.folder === folder)) {
      result.push({ folder, source: folder });
    }
  }
  return result;
}

/**
 * Returns a stream that moves the files of production dependencies, read from their `source`
 * folders, to their `folder` (see {@link getProductionDependencies}). Files outside of these
 * folders pass unchanged. With Bun's hoisted linker the folders are the same, and the stream
 * changes nothing.
 *
 * With the isolated linker, it drops the commands that Bun links for the dependencies of each
 * package in the store (`node_modules/.bin`), which point into the store. The product doesn't ship
 * the commands of nested packages with either linker: the packaging filters drop dot folders.
 */
export function toPackagedLayout(
  dependencies: readonly IProductionDependency[],
): NodeJS.ReadWriteStream {
  // The hoisted layout can have a package in several folders, which share its folder in the store.
  const moved = new Map<string, IProductionDependency[]>();
  for (const dependency of dependencies) {
    if (dependency.source !== dependency.folder) {
      moved.set(dependency.source, [
        ...(moved.get(dependency.source) ?? []),
        dependency,
      ]);
    }
  }
  if (moved.size === 0) {
    return through();
  }
  return through(function (file: BuildFile) {
    for (
      let current = file.path;
      path.dirname(current) !== current;
      current = path.dirname(current)
    ) {
      const destinations = moved.get(current);
      if (destinations) {
        const relative = path.relative(current, file.path);
        const [first, second] = relative.split(path.sep);
        if (first === "node_modules" && second === ".bin") {
          return;
        }
        // Create every copy before emitting any: the streams downstream can change a file
        // synchronously when it is emitted (for example its source map URL).
        const copies = destinations.map((dependency, index) => {
          const copy =
            index === 0
              ? file
              : new BuildFile({
                  cwd: file.cwd,
                  base: file.base,
                  path: file.path,
                  mode: file.mode,
                  mtime: file.mtime,
                  contents: Buffer.from(file.contents),
                });
          copy.path = path.join(dependency.folder, relative);
          return copy;
        });
        for (const copy of copies) {
          this.push(copy);
        }
        return;
      }
    }
    this.push(file);
  });
}

/**
 * A production dependency to package at `node_modules/<name>`, where `<name>` is the name that it is
 * installed under: its `folder` relative to `base`.
 */
export interface IFlatProductionDependency extends IProductionDependency {
  /** The folder whose `node_modules` holds the package in the hoisted layout. */
  readonly base: string;
}

/**
 * Maps production dependencies to a flat layout: each one at `node_modules/<name>`, wherever the
 * install put it (in the project's `node_modules`, a parent's, or nested in another package). Throws
 * when two packages have the same name, which a flat layout can't hold.
 */
export function toFlatProductionDependencies(
  dependencies: readonly IProductionDependency[],
): IFlatProductionDependency[] {
  const nodeModules = `${path.sep}node_modules${path.sep}`;
  const result = new Map<string, IFlatProductionDependency>();
  for (const dependency of dependencies) {
    const index = dependency.folder.lastIndexOf(nodeModules);
    if (index === -1) {
      throw new Error(`${dependency.folder} is not in a node_modules folder.`);
    }
    const name = dependency.folder
      .slice(index + nodeModules.length)
      .split(path.sep)
      .join("/");
    const existing = result.get(name);
    if (existing) {
      throw new Error(
        `Production dependencies ${existing.folder} and ${dependency.folder} are both named ${name}, so they can't both be packaged at node_modules/${name}.`,
      );
    }
    result.set(name, {
      ...dependency,
      base: dependency.folder.slice(0, index),
    });
  }
  return [...result.values()];
}

/**
 * Returns the production dependencies of the project in `folderPath` (see
 * {@link getProductionDependencies}), to package in a flat layout: the layout of an install of the
 * project on its own, whatever its workspace hoisted next to it.
 */
export function getFlatProductionDependencies(
  folderPath: string,
): IFlatProductionDependency[] {
  return toFlatProductionDependencies(getProductionDependencies(folderPath));
}

if (import.meta.main) {
  console.log(
    JSON.stringify(
      getProductionDependencies(root).map((dependency) => dependency.folder),
      null,
      "  ",
    ),
  );
}
