/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from "fs";
import path from "path";
import * as jsoncParser from "jsonc-parser";
import { licenseSections } from "./licenses.ts";
import {
  getProductionDependencies,
  moduleIgnorePatterns,
} from "./dependencies.ts";
import {
  type IExtensionDefinition,
  ensureBuiltInExtension,
} from "./builtInExtensions.ts";
import { createGlobFilter } from "./changedFiles.ts";
import { runTypeScript } from "./typescript.ts";
import {
  bundleExtensions,
  getBuildRootsForExtension,
} from "./extensionMedia.ts";
export { buildExtensionMedia } from "./extensionMedia.ts";

import { createRequire } from "module";
const require = createRequire(import.meta.url);

const root = path.dirname(path.dirname(import.meta.dirname));

const minifyResource = createGlobFilter(
  ["**/*.json", "**/*.code-snippets"],
  false,
);
const executable = createGlobFilter(["**/*.sh"], false);

function copyExtensionFile(
  source: string,
  output: string,
  relative: string,
  kind: "bundled" | "marketplace" | "plain" | "dependency",
) {
  const destination = path.join(output, relative);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  if (kind !== "dependency" && minifyResource(relative)) {
    const contents = fs.readFileSync(source);
    const errors: jsoncParser.ParseError[] = [];
    const data = jsoncParser.parse(contents.toString(), errors, {
      allowTrailingComma: true,
    });
    if (relative === "package.json" && kind !== "plain") {
      if (errors.length) {
        throw new Error(`Invalid extension manifest: ${source}`);
      }
      delete data.scripts;
      delete data.dependencies;
      delete data.devDependencies;
      if (kind === "bundled" && data.main) {
        data.main = data.main.replace("/out/", "/dist/");
      }
    }
    fs.writeFileSync(
      destination,
      errors.length ? contents : JSON.stringify(data),
    );
    fs.chmodSync(destination, fs.statSync(source).mode & 0o777);
  } else {
    fs.copyFileSync(source, destination);
    if (executable(relative)) {
      fs.chmodSync(destination, 0o755);
    }
  }
}

/**
 * Finds the folder of an installed package the way Node.js resolves it from `fromFolder`. With
 * Bun's hoisted layout a package can be in the folder's own node_modules or in a parent's.
 */
function findPackageFolder(fromFolder: string, packageName: string): string {
  for (
    let current = path.resolve(fromFolder);
    ;
    current = path.dirname(current)
  ) {
    const candidate = path.join(current, "node_modules", packageName);
    if (fs.existsSync(path.join(candidate, "package.json"))) {
      return candidate;
    }
    if (path.dirname(current) === current) {
      throw new Error(`Cannot find package ${packageName} from ${fromFolder}`);
    }
  }
}

/**
 * Returns whether the `.vscodeignore` of an extension packages the file at `filePath` (a path with
 * `/` separators, relative to the extension folder), like `vsce` does: a file is packaged unless a
 * pattern ignores it, and a negated pattern (`!`) packages it again. A pattern without a wildcard in
 * its last segment also matches the files in a folder of that name.
 */
export function createVscodeignoreFilter(
  extensionPath: string,
): (filePath: string) => boolean {
  const ignoreFilePath = path.join(extensionPath, ".vscodeignore");
  const patterns = fs.existsSync(ignoreFilePath)
    ? fs
        .readFileSync(ignoreFilePath, "utf8")
        .split(/[\r\n]/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"))
    : [];
  const allPatterns = [
    ...patterns,
    ...patterns
      .filter((pattern) => !/(^|\/)[^/]*\*[^/]*$/.test(pattern))
      .map((pattern) =>
        pattern.endsWith("/") ? `${pattern}**` : `${pattern}/**`,
      ),
  ];
  const ignored = allPatterns.filter((pattern) => !pattern.startsWith("!"));
  const negated = allPatterns.filter((pattern) => pattern.startsWith("!"));
  const excluded = createGlobFilter([...ignored, ...negated]);
  return (filePath) => !excluded(filePath);
}

function addGitDependency(extensionPath: string, entries: Map<string, string>) {
  const dependency = "@vscode/fs-copyfile";
  const isPackaged = createVscodeignoreFilter(extensionPath);
  // The package can be hoisted out of the extension's node_modules; it is packaged at
  // node_modules/<dependency> inside the extension. Only the package's own files are
  // packaged: its dependencies (e.g. build-time node-addon-api) can be nested in it.
  const dependencyFolder = findPackageFolder(extensionPath, dependency);
  for (const entry of fs.readdirSync(dependencyFolder, {
    recursive: true,
    withFileTypes: true,
  })) {
    const localPath = path.join(entry.parentPath, entry.name);
    const relative = path.relative(dependencyFolder, localPath);
    if (!entry.isFile() || relative.startsWith(`node_modules${path.sep}`)) {
      continue;
    }
    const filePath = path.join("node_modules", dependency, relative);
    // Exclude non-.node files from build directories to avoid timestamp-sensitive
    // artifacts (e.g. Makefile) that break macOS universal builds due to SHA mismatches.
    const parts = filePath.split(path.sep);
    if (parts.indexOf("build") !== -1 && !filePath.endsWith(".node")) {
      continue;
    }
    if (!isPackaged(parts.join("/"))) {
      continue;
    }
    entries.set(parts.join("/"), localPath);
  }
}

async function packageLocalExtension(
  folder: string,
  output: string,
  forWeb: boolean,
) {
  const name = path.basename(folder);
  const script = path.join(
    folder,
    forWeb ? "esbuild.browser.mts" : "esbuild.mts",
  );
  const bundled = fs.existsSync(script);
  if (bundled) {
    const config = forWeb ? "tsconfig.browser.json" : "tsconfig.json";
    await Promise.all([
      bundleExtensions("bundling extension", false, [{ script, cwd: folder }]),
      ...getBuildRootsForExtension(folder).map((dir) =>
        runTypeScript(path.join(dir, config), "typechecking extension"),
      ),
    ]);
  } else {
    const manifest = require(path.join(folder, "package.json"));
    const dependencies = [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.optionalDependencies ?? {}),
    ];
    if (dependencies.length) {
      throw new Error(
        `Extension ${name} must bundle its production dependencies: ${dependencies.join(", ")}`,
      );
    }
  }
  const vsce = require("@vscode/vsce") as typeof import("@vscode/vsce");
  const files = await vsce.listFiles({
    cwd: folder,
    packageManager: vsce.PackageManager.None,
  });
  const entries = new Map(
    files.map((file) => [
      file.split(path.sep).join("/"),
      path.join(folder, file),
    ]),
  );
  if (bundled && name === "git") {
    addGitDependency(folder, entries);
  }
  for (const [relative, source] of entries) {
    copyExtensionFile(
      source,
      path.join(output, name),
      relative,
      bundled ? "bundled" : "plain",
    );
  }
  const prefix = `extensions/${name}/`;
  for (const [file, text] of licenseSections()) {
    if (!file.startsWith(prefix) || file.endsWith(".json")) {
      continue;
    }
    const relative = file.slice(prefix.length);
    if (
      !relative.startsWith("test/") &&
      !relative.startsWith("chat-lib/") &&
      !entries.has(relative)
    ) {
      const destination = path.join(output, name, relative);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, text);
    }
  }
}

/**
 * All extensions that are known to have some native component and thus must be built on the
 * platform that is being built.
 */
const nativeExtensions = ["git", "microsoft-authentication"];

const excludedExtensions = [
  "vscode-api-tests",
  "vscode-colorize-tests",
  "vscode-colorize-perf-tests",
  "vscode-test-resolver",
  "ms-vscode.node-debug",
  "ms-vscode.node-debug2",
];

const marketplaceWebExtensionsExclude = new Set([
  "ms-vscode.node-debug",
  "ms-vscode.node-debug2",
  "ms-vscode.js-debug-companion",
  "ms-vscode.js-debug",
  "ms-vscode.vscode-js-profile-table",
]);

const productJson = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, "../../product.json"), "utf8"),
);
const builtInExtensions: IExtensionDefinition[] =
  productJson.builtInExtensions || [];
const webBuiltInExtensions: IExtensionDefinition[] =
  productJson.webBuiltInExtensions || [];

type ExtensionKind = "ui" | "workspace" | "web";
interface IExtensionManifest {
  main?: string;
  browser?: string;
  extensionKind?: ExtensionKind | ExtensionKind[];
  extensionPack?: string[];
  extensionDependencies?: string[];
  contributes?: { [id: string]: any };
}
/**
 * Loosely based on `getExtensionKind` from `src/workbench/src/services/extensions/common/extensionManifestPropertiesService.ts`
 */
export function isWebExtension(manifest: IExtensionManifest): boolean {
  if (Boolean(manifest.browser)) {
    return true;
  }
  if (Boolean(manifest.main)) {
    return false;
  }
  // neither browser nor main
  if (typeof manifest.extensionKind !== "undefined") {
    const extensionKind = Array.isArray(manifest.extensionKind)
      ? manifest.extensionKind
      : [manifest.extensionKind];
    if (extensionKind.indexOf("web") >= 0) {
      return true;
    }
  }
  if (typeof manifest.contributes !== "undefined") {
    for (const id of ["debuggers", "terminal", "typescriptServerPlugins"]) {
      if (manifest.contributes.hasOwnProperty(id)) {
        return false;
      }
    }
  }
  return true;
}

export async function packageNonNativeExtensions() {
  await packageMarketplaceExtensions(false);
  await packageLocalExtensions(false, "non-native");
}

export async function packageLocalExtensions(
  forWeb: boolean,
  group: "native" | "non-native" | "all" = "all",
) {
  const output = path.join(
    root,
    forWeb ? ".build/web/extensions" : ".build/extensions",
  );
  const tasks: Promise<void>[] = [];
  for (const manifest of fs.globSync("src/extensions/*/package.json", {
    cwd: root,
  })) {
    const folder = path.dirname(path.join(root, manifest));
    const name = path.basename(folder);
    if (
      group !== "all" &&
      nativeExtensions.includes(name) !== (group === "native")
    ) {
      continue;
    }
    if (
      excludedExtensions.includes(name) ||
      builtInExtensions.some((extension) => extension.name === name)
    ) {
      continue;
    }
    if (!forWeb || isWebExtension(require(path.join(root, manifest)))) {
      tasks.push(packageLocalExtension(folder, output, forWeb));
    }
  }
  if (!forWeb) {
    const rules = [".moduleignore", `.moduleignore.${process.platform}`].map(
      (file) => path.join(root, "build", file),
    );
    for (const {
      folder,
      destination,
    } of getSharedExtensionDependencyFolders()) {
      copySharedDependency(
        folder,
        destination,
        path.join(root, ".build"),
        rules,
      );
    }
  }
  await Promise.all(tasks);
}

const sharedTypeScriptDestination = "extensions/node_modules/typescript";
const unusedTypeScriptLibFiles = new Set([
  "tsc.js",
  "_tsc.js",
  "tsc6.js",
  "_tsc6.js",
  "typescriptServices.js",
  "_typescriptServices.js",
]);

/**
 * Whether the built-in extensions need the file at `relativePath` (a path with `/` separators,
 * relative to the package folder) of the TypeScript that they share. They use only `package.json`
 * and the files in `lib`, and of those neither the compiler (`tsc`), nor the `typescriptServices`
 * bundle, nor the type declarations other than the standard library's, `typescript.d.ts` and
 * `protocol.d.ts`. `.moduleignore` leaves out more of them when the product is packaged.
 */
export function isPackagedTypeScriptFile(relativePath: string): boolean {
  const [first, second, ...rest] = relativePath.split("/");
  if (
    relativePath === "" ||
    (first === "package.json" && second === undefined)
  ) {
    return true;
  }
  if (first !== "lib") {
    return false;
  }
  if (second === undefined || rest.length > 0) {
    return true;
  }
  if (unusedTypeScriptLibFiles.has(second)) {
    return false;
  }
  return (
    !second.endsWith(".d.ts") ||
    second === "lib.d.ts" ||
    /^lib\..*\.d\.ts$/.test(second) ||
    second === "protocol.d.ts" ||
    second === "typescript.d.ts"
  );
}

/**
 * Returns the production dependencies of `src/extensions/package.json` (shared by the built-in
 * extensions) with their destination in the build: their folder in the layout of `extensions`
 * (`extensions/node_modules/...`). `folder` holds the
 * files of the package (in Bun's virtual store with the isolated linker).
 */
function getSharedExtensionDependencyFolders(): {
  folder: string;
  destination: string;
}[] {
  const extensionsNodeModules = path.join(
    root,
    "src/extensions",
    "node_modules",
  );
  const result = new Map<string, string>();
  for (const { folder, source } of getProductionDependencies(
    "src/extensions/",
  )) {
    const relative = path.relative(extensionsNodeModules, folder);
    if (relative.startsWith("..")) {
      throw new Error(
        `Unexpected location of a shared extension dependency: ${folder}`,
      );
    }
    const destination = path.posix.join(
      "extensions",
      "node_modules",
      relative.split(path.sep).join("/"),
    );
    const existing = result.get(destination);
    if (existing && existing !== source) {
      throw new Error(
        `Shared extension dependencies ${existing} and ${source} would both be packaged at ${destination}`,
      );
    }
    result.set(destination, source);
  }
  return [...result].map(([destination, folder]) => ({ folder, destination }));
}

export function copySharedDependency(
  folder: string,
  destination: string,
  output: string,
  rules: string[],
) {
  const filters = rules.map((rule) => {
    const { excludes, includes } = moduleIgnorePatterns(rule);
    return createGlobFilter(["**", ...excludes, ...includes], false);
  });
  for (const file of fs.globSync("**/*", {
    cwd: folder,
    exclude: ["**/{test,tests}/**"],
    withFileTypes: true,
  })) {
    if (!file.isFile()) {
      continue;
    }
    const source = path.join(file.parentPath, file.name);
    const relative = path.relative(folder, source).split(path.sep).join("/");
    if (
      destination === sharedTypeScriptDestination &&
      !isPackagedTypeScriptFile(relative)
    ) {
      continue;
    }
    const packaged = `${destination}/${relative}`;
    if (filters.every((matches) => matches(packaged))) {
      copyExtensionFile(source, output, packaged, "dependency");
    }
  }
}

export async function packageMarketplaceExtensions(forWeb: boolean) {
  const extensions = forWeb
    ? [
        ...builtInExtensions.filter(
          (e) => !marketplaceWebExtensionsExclude.has(e.name),
        ),
        ...webBuiltInExtensions,
      ]
    : builtInExtensions;
  await Promise.all(
    extensions.map(async (extension) => {
      const folder = await ensureBuiltInExtension(extension);
      if (!folder) {
        return;
      }
      const output = path.join(
        root,
        forWeb ? ".build/web/extensions" : ".build/extensions",
        extension.name,
      );
      for (const file of fs.readdirSync(folder, {
        recursive: true,
        withFileTypes: true,
      })) {
        if (file.isFile()) {
          const source = path.join(file.parentPath, file.name);
          const relative = path
            .relative(folder, source)
            .split(path.sep)
            .join("/");
          copyExtensionFile(source, output, relative, "marketplace");
        }
      }
    }),
  );
}

export interface IScannedBuiltinExtension {
  readonly extensionPath: string;
  readonly packageJSON: unknown;
  readonly packageNLS: unknown | undefined;
  readonly readmePath: string | undefined;
  readonly changelogPath: string | undefined;
}

export function scanBuiltinExtensions(
  extensionsRoot: string,
  exclude: string[] = [],
): IScannedBuiltinExtension[] {
  const scannedExtensions: IScannedBuiltinExtension[] = [];

  try {
    const extensionsFolders = fs.readdirSync(extensionsRoot);
    for (const extensionFolder of extensionsFolders) {
      if (exclude.indexOf(extensionFolder) >= 0) {
        continue;
      }
      const packageJSONPath = path.join(
        extensionsRoot,
        extensionFolder,
        "package.json",
      );
      if (!fs.existsSync(packageJSONPath)) {
        continue;
      }
      const packageJSON = JSON.parse(
        fs.readFileSync(packageJSONPath).toString("utf8"),
      );
      if (!isWebExtension(packageJSON)) {
        continue;
      }
      const children = fs.readdirSync(
        path.join(extensionsRoot, extensionFolder),
      );
      const packageNLSPath = children.filter(
        (child) => child === "package.nls.json",
      )[0];
      const packageNLS = packageNLSPath
        ? JSON.parse(
            fs
              .readFileSync(
                path.join(extensionsRoot, extensionFolder, packageNLSPath),
              )
              .toString(),
          )
        : undefined;
      const readme = children.filter((child) =>
        /^readme(\.txt|\.md|)$/i.test(child),
      )[0];
      const changelog = children.filter((child) =>
        /^changelog(\.txt|\.md|)$/i.test(child),
      )[0];

      scannedExtensions.push({
        extensionPath: extensionFolder,
        packageJSON,
        packageNLS,
        readmePath: readme ? path.join(extensionFolder, readme) : undefined,
        changelogPath: changelog
          ? path.join(extensionFolder, changelog)
          : undefined,
      });
    }
    return scannedExtensions;
  } catch (ex) {
    return scannedExtensions;
  }
}

export function translatePackageJSON(
  packageJSON: string,
  packageNLSPath: string,
) {
  interface NLSFormat {
    [key: string]: string | { message: string; comment: string[] };
  }
  const CharCode_PC = "%".charCodeAt(0);
  const packageNls: NLSFormat = JSON.parse(
    fs.readFileSync(packageNLSPath).toString(),
  );
  const translate = (obj: any) => {
    for (const key in obj) {
      const val = obj[key];
      if (Array.isArray(val)) {
        val.forEach(translate);
      } else if (val && typeof val === "object") {
        translate(val);
      } else if (
        typeof val === "string" &&
        val.charCodeAt(0) === CharCode_PC &&
        val.charCodeAt(val.length - 1) === CharCode_PC
      ) {
        const translated = packageNls[val.substr(1, val.length - 2)];
        if (translated) {
          obj[key] =
            typeof translated === "string"
              ? translated
              : typeof translated.message === "string"
                ? translated.message
                : val;
        }
      }
    }
  };
  translate(packageJSON);
  return packageJSON;
}
