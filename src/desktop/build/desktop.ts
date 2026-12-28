/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  rename,
  replace,
  filter,
  readManifest,
} from "../../../build/lib/fileTransforms.ts";
import * as fs from "fs";
import * as path from "path";
import { Readable } from "node:stream";
import { merge } from "../../../build/lib/streams.ts";
import { readFiles, writeFiles } from "../../../build/lib/buildFiles.ts";
import * as util from "../../../build/lib/util.ts";
import { getVersion } from "../../../build/lib/getVersion.ts";
import { readISODate, writeISODate } from "../../../build/lib/date.ts";
import * as task from "../../../build/lib/task.ts";
import { inlineMeta } from "../../../build/lib/inlineMeta.ts";
import { computeNLSMetadataHash } from "../../../build/lib/nlsMetadata.ts";
import packageJson from "../../../package.json" with { type: "json" };
import product from "../../../product.json" with { type: "json" };
import * as crypto from "crypto";
import * as i18n from "../../../build/lib/i18n.ts";
import {
  getProductionDependencies,
  toPackagedLayout,
} from "../../../build/lib/dependencies.ts";
import { prepareElectron } from "../../../build/lib/electron.ts";
import { getElectronVersion } from "../../../build/lib/electronVersion.ts";
import { createAsar } from "../../../build/lib/asar.ts";
import { parseArgs } from "node:util";
import {
  compileNonNativeExtensionsBuildTask,
  compileNativeExtensionsBuildTask,
  compileAllExtensionsBuildTask,
  compileExtensionMediaBuildTask,
  cleanExtensionsBuildTask,
} from "../../extensions/build/tasks.mts";
import { copyCodiconsTask } from "../../../build/lib/compilation.ts";
import { getRipgrepExcludeFilter } from "../../../build/lib/ripgrep.ts";
import {
  ensureOSProxyResolverPlatformPackage,
  getOSProxyResolverExcludeFilter,
  getOSProxyResolverPlatformFiles,
} from "../../../build/lib/osProxyResolver.ts";
import { readDictationRuntimeResults } from "../../../build/dictation-runtime/common.ts";
import { patchWin32Dependencies } from "../../../build/lib/win32Resources.ts";
import { runBundle } from "../../../build/bundle/run.ts";
import {
  bundleDirectory,
  getBootstrapEntryPointsForTarget,
} from "../../../build/bundle/targets.ts";
import {
  generateNodeCompileCache,
  shouldGenerateNodeCompileCache,
} from "../../../build/lib/nodeCompileCache.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const commit = getVersion(root);
const sourceMappingURLBase = `https://main.vscode-cdn.net/sourcemaps/${commit}`;
const isCI =
  !!process.env["CI"] ||
  !!process.env["BUILD_ARTIFACTSTAGINGDIRECTORY"] ||
  !!process.env["GITHUB_WORKSPACE"];
const useCdnSourceMapsForPackagingTasks = isCI;
const stripSourceMapsInPackagingTasks = isCI;

task.task("core-ci-pr", async () =>
  (await import("../../../build/ci/core.ts")).runCoreCI(true),
);
task.task("core-ci", async () =>
  (await import("../../../build/ci/core.ts")).runCoreCI(false),
);

/**
 * Compute checksums for some files.
 *
 * @param out The out folder to read the file from.
 * @param filenames The paths to compute a checksum for.
 * @return A map of paths to checksums.
 */
function computeChecksums(
  out: string,
  filenames: string[],
): Record<string, string> {
  const result: Record<string, string> = {};
  filenames.forEach(function (filename) {
    const fullPath = path.join(process.cwd(), out, filename);
    result[filename] = computeChecksum(fullPath);
  });
  return result;
}

/**
 * Compute checksums for a file.
 *
 * @param filename The absolute path to a filename.
 * @return The checksum for `filename`.
 */
function computeChecksum(filename: string): string {
  const contents = fs.readFileSync(filename);

  const hash = crypto
    .createHash("sha256")
    .update(contents)
    .digest("base64")
    .replace(/=+$/, "");

  return hash;
}

// foundry-local-sdk (on-device chat dictation) loads its N-API addons and shared
// libraries from the per-user runtime cache. Exclude the package's native files,
// which may require a newer glibc than VS Code's supported maximum.
function getFoundryLocalExcludeFilter(): string[] {
  return ["**", "!**/foundry-local-sdk/prebuilds/**"];
}

function packageTask(
  platform: string,
  arch: string,
  sourceFolderName: string,
  destinationFolderName: string,
  _opts?: { stats?: boolean },
) {
  const destination = path.join(path.dirname(root), destinationFolderName);
  platform = platform || process.platform;

  const task = async () => {
    const out = sourceFolderName;
    const versionedResourcesFolder = util.getVersionedResourcesFolder(
      platform,
      commit!,
    );
    const quality = (product as { quality?: string }).quality;
    const version =
      quality && quality !== "stable"
        ? `${packageJson.version}-${quality}`
        : packageJson.version;
    await ensureOSProxyResolverPlatformPackage(platform, arch);
    const app = await prepareElectron(destination, platform, arch, version);

    const checksums = computeChecksums(out, [
      "vs/base/parts/sandbox/electron-browser/preload.js",
      "vs/workbench/workbench.desktop.main.js",
      "vs/workbench/workbench.desktop.main.css",
      "vs/workbench/api/node/extensionHostProcess.js",
      "vs/code/electron-browser/workbench/workbench.html",
      "vs/code/electron-browser/workbench/workbench.js",
    ]);

    const src = readFiles(out + "/**", { base: "." })
      .pipe(
        rename(function (path) {
          path.dirname = path.dirname!.replace(new RegExp("^" + out), "out");
        }),
      )
      .pipe(util.setExecutableBit(["**/*.sh"]));

    const platformSpecificBuiltInExtensionsExclusions =
      product.builtInExtensions
        .filter((ext) => {
          if (!(ext as { platforms?: string[] }).platforms) {
            return false;
          }

          const set = new Set((ext as { platforms?: string[] }).platforms);
          return !set.has(platform);
        })
        .map((ext) => `!.build/extensions/${ext.name}/**`);

    const extensions = readFiles(
      [".build/extensions/**", ...platformSpecificBuiltInExtensionsExclusions],
      { base: ".build", dot: true },
    );

    const sourceFilterPattern = stripSourceMapsInPackagingTasks
      ? ["**", "!**/*.{js,css}.map"]
      : ["**"];
    const sources = merge(src, extensions).pipe(
      filter(sourceFilterPattern, { dot: true }),
    );

    const name = product.nameShort;
    const packageJsonUpdates: Record<string, unknown> = { name, version };

    if (platform === "linux") {
      packageJsonUpdates.desktopName = `${product.applicationName}.desktop`;
    }

    const manifest = readManifest("package.json", packageJsonUpdates);
    const dictationRuntime = readDictationRuntimeResults();
    const productFile = readManifest("product.json", {
      commit,
      nlsMetadataHash: computeNLSMetadataHash(path.join(root, out), commit),
      date: readISODate(out),
      checksums,
      version,
      ...(dictationRuntime && { dictationRuntime }),
    });

    const license = readFiles(
      [product.licenseFileName, "ThirdPartyNotices.txt"],
      { base: ".", allowEmpty: true },
    );

    // TODO the API should be copied to `out` during compile, not here
    const api = readFiles("src/vscode-dts/vscode.d.ts").pipe(
      rename("out/vscode-dts/vscode.d.ts"),
    );

    const telemetry = readFiles(".build/telemetry/**", {
      base: ".build/telemetry",
      dot: true,
    });

    const productionDependencies = getProductionDependencies(root);
    const dependenciesSrc = productionDependencies
      .map((d) => path.relative(root, d.source))
      .map((d) => [`${d}/**`, `!${d}/**/{test,tests}/**`])
      .flat()
      .concat("!**/*.mk");

    const depFilterPattern = [
      "**",
      `!**/${getElectronVersion().electronVersion}/**`,
      "!**/bin/darwin-arm64-87/**",
      "!**/package-lock.json",
      "!**/yarn.lock",
    ];
    if (stripSourceMapsInPackagingTasks) {
      depFilterPattern.push("!**/*.{js,css}.map");
    }

    const cleanedDeps = readFiles(dependenciesSrc, { base: ".", dot: true })
      .pipe(toPackagedLayout(productionDependencies))
      .pipe(filter(depFilterPattern))
      .pipe(
        util.cleanNodeModules(
          path.join(import.meta.dirname, "../../../build", ".moduleignore"),
        ),
      )
      .pipe(
        util.cleanNodeModules(
          path.join(
            import.meta.dirname,
            "../../../build",
            `.moduleignore.${process.platform}`,
          ),
        ),
      );
    const osProxyResolverPlatformPackage = readFiles(
      getOSProxyResolverPlatformFiles(platform, arch),
      { base: ".", dot: true, allowEmpty: true },
    );

    const deps = merge(cleanedDeps, osProxyResolverPlatformPackage)
      .pipe(filter(getRipgrepExcludeFilter(platform, arch), { dot: true }))
      .pipe(filter(getFoundryLocalExcludeFilter(), { dot: true }))
      .pipe(
        filter(getOSProxyResolverExcludeFilter(platform, arch), { dot: true }),
      )
      .pipe(util.updateDependencySourceMaps(sourceMappingURLBase))
      .pipe(
        createAsar(
          path.join(process.cwd(), "node_modules"),
          [
            "**/*.node",
            "**/@vscode/ripgrep-universal/bin/**",
            "**/node-pty/build/Release/*",
            "**/node-pty/build/Release/conpty/*",
            "**/node-pty/lib/worker/conoutSocketWorker.js",
            "**/node-pty/lib/shared/conout.js",
            // node-pty spawns `conoutSocketWorker.js` as a Worker from the unpacked
            // tree (Windows only). Unpack node-pty's `package.json` alongside it so
            // Node finds a `package.json` without `"type": "module"` when walking up
            // from the worker file. Otherwise the lookup reaches the app's own
            // `package.json` (`"type": "module"`), the CommonJS worker is loaded as
            // ESM and throws `exports is not defined`, the worker never signals ready,
            // and node-pty blocks the pty host on `ConnectNamedPipe`.
            "**/node-pty/package.json",
            "**/*.wasm",
            "**/@vscode/vsce-sign/bin/*",
          ],
          ["**/*.mk"],
          [
            "node_modules/vsda/**", // retain copy of `vsda` in node_modules for internal use
            // The sandbox runtime is spawned as a standalone Node subprocess (no ASAR
            // resolution hook), so it and its transitive JS dependencies must remain as
            // real files under `node_modules`. Keep them duplicated out of the archive.
            "node_modules/@vscode/sandbox-runtime/**", // includes its nested `commander`
            "node_modules/@pondwader/socks5-server/**",
            "node_modules/shell-quote/**",
            "node_modules/zod/**",
          ],
          "node_modules.asar",
        ),
      );

    const mergeStreams = [
      Readable.from([manifest, productFile]),
      license,
      api,
      telemetry,
      sources,
      deps,
    ];
    let all = merge(...mergeStreams);

    if (platform === "win32") {
      all = merge(
        all,
        readFiles(
          [
            "src/resources/win32/bower.ico",
            "src/resources/win32/c.ico",
            "src/resources/win32/code.ico",
            "src/resources/win32/config.ico",
            "src/resources/win32/cpp.ico",
            "src/resources/win32/csharp.ico",
            "src/resources/win32/css.ico",
            "src/resources/win32/default.ico",
            "src/resources/win32/go.ico",
            "src/resources/win32/html.ico",
            "src/resources/win32/jade.ico",
            "src/resources/win32/java.ico",
            "src/resources/win32/javascript.ico",
            "src/resources/win32/json.ico",
            "src/resources/win32/less.ico",
            "src/resources/win32/markdown.ico",
            "src/resources/win32/php.ico",
            "src/resources/win32/powershell.ico",
            "src/resources/win32/python.ico",
            "src/resources/win32/react.ico",
            "src/resources/win32/ruby.ico",
            "src/resources/win32/sass.ico",
            "src/resources/win32/shell.ico",
            "src/resources/win32/sql.ico",
            "src/resources/win32/typescript.ico",
            "src/resources/win32/vue.ico",
            "src/resources/win32/xml.ico",
            "src/resources/win32/yaml.ico",
            "src/resources/win32/code_70x70.png",
            "src/resources/win32/code_150x150.png",
          ],
          { base: "src" },
        ),
      );
    } else if (platform === "linux") {
      const policyDest = readFiles(".build/policies/linux/**", {
        base: ".build/policies/linux",
      }).pipe(rename((f) => (f.dirname = `policies/${f.dirname}`)));
      all = merge(
        all,
        readFiles("src/resources/linux/code.png", { base: "src" }),
        policyDest,
      );
    } else if (platform === "darwin") {
      const shortcut = readFiles("src/resources/darwin/bin/code.sh")
        .pipe(replace("@@APPNAME@@", product.applicationName))
        .pipe(replace("@@NAME@@", product.nameShort))
        .pipe(rename("bin/" + product.applicationName));
      const policyDest = readFiles(".build/policies/darwin/**", {
        base: ".build/policies/darwin",
      }).pipe(rename((f) => (f.dirname = `policies/${f.dirname}`)));
      all = merge(all, shortcut, policyDest);
    }

    let result: NodeJS.ReadWriteStream = all
      .pipe(filter(["**", "!**/.github/**"], { dot: true })) // https://github.com/microsoft/vscode/issues/116523
      .pipe(rename((file) => (file.dirname = path.join(app, file.dirname))));

    if (platform === "linux") {
      result = merge(
        result,
        readFiles("src/resources/completions/bash/code", { base: "." })
          .pipe(replace("@@APPNAME@@", product.applicationName))
          .pipe(
            rename(function (f) {
              f.basename = product.applicationName;
            }),
          ),
      );

      result = merge(
        result,
        readFiles("src/resources/completions/zsh/_code", { base: "." })
          .pipe(replace("@@APPNAME@@", product.applicationName))
          .pipe(
            rename(function (f) {
              f.basename = "_" + product.applicationName;
            }),
          ),
      );
    }

    if (platform === "win32") {
      result = merge(
        result,
        readFiles("src/resources/win32/bin/code.js", {
          base: "src/resources/win32",
          allowEmpty: true,
        }),
      );

      if (versionedResourcesFolder) {
        result = merge(
          result,
          readFiles("src/resources/win32/versioned/bin/code.cmd", {
            base: "src/resources/win32/versioned",
          })
            .pipe(replace("@@NAME@@", product.nameShort))
            .pipe(replace("@@VERSIONFOLDER@@", versionedResourcesFolder))
            .pipe(
              rename(function (f) {
                f.basename = product.applicationName;
              }),
            ),
        );

        result = merge(
          result,
          readFiles("src/resources/win32/versioned/bin/code.sh", {
            base: "src/resources/win32/versioned",
          })
            .pipe(replace("@@NAME@@", product.nameShort))
            .pipe(replace("@@PRODNAME@@", product.nameLong))
            .pipe(replace("@@VERSION@@", version))
            .pipe(replace("@@COMMIT@@", String(commit)))
            .pipe(replace("@@APPNAME@@", product.applicationName))
            .pipe(replace("@@VERSIONFOLDER@@", versionedResourcesFolder))
            .pipe(
              replace(
                "@@SERVERDATAFOLDER@@",
                product.serverDataFolderName || ".vscode-remote",
              ),
            )
            .pipe(replace("@@QUALITY@@", quality!))
            .pipe(
              rename(function (f) {
                f.basename = product.applicationName;
                f.extname = "";
              }),
            ),
        );
      } else {
        result = merge(
          result,
          readFiles("src/resources/win32/bin/code.cmd", {
            base: "src/resources/win32",
          })
            .pipe(replace("@@NAME@@", product.nameShort))
            .pipe(
              rename(function (f) {
                f.basename = product.applicationName;
              }),
            ),
        );

        result = merge(
          result,
          readFiles("src/resources/win32/bin/code.sh", {
            base: "src/resources/win32",
          })
            .pipe(replace("@@NAME@@", product.nameShort))
            .pipe(replace("@@PRODNAME@@", product.nameLong))
            .pipe(replace("@@VERSION@@", version))
            .pipe(replace("@@COMMIT@@", String(commit)))
            .pipe(replace("@@APPNAME@@", product.applicationName))
            .pipe(
              replace(
                "@@SERVERDATAFOLDER@@",
                product.serverDataFolderName || ".vscode-remote",
              ),
            )
            .pipe(replace("@@QUALITY@@", String(quality)))
            .pipe(
              rename(function (f) {
                f.basename = product.applicationName;
                f.extname = "";
              }),
            ),
        );
      }

      result = merge(
        result,
        readFiles("src/desktop/packaging/win32/VisualElementsManifest.xml", {
          base: "src/desktop/packaging/win32",
        })
          .pipe(
            replace(
              "@@VERSIONFOLDER@@",
              versionedResourcesFolder ? `${versionedResourcesFolder}\\` : "",
            ),
          )
          .pipe(rename(product.nameShort + ".VisualElementsManifest.xml")),
      );

      result = merge(
        result,
        readFiles(".build/policies/win32/**", {
          base: ".build/policies/win32",
        }).pipe(rename((f) => (f.dirname = `policies/${f.dirname}`))),
      );

      if (quality === "stable" || quality === "insider") {
        result = merge(
          result,
          readFiles(".build/win32/appx/**", { base: ".build/win32" }),
        );
        const rawVersion = version.replace(/-\w+$/, "").split(".");
        const appxVersion = `${rawVersion[0]}.0.${rawVersion[1]}.${rawVersion[2]}`;
        result = merge(
          result,
          readFiles("src/desktop/packaging/win32/appx/AppxManifest.xml", {
            base: ".",
          })
            .pipe(replace("@@AppxPackageName@@", product.win32AppUserModelId))
            .pipe(replace("@@AppxPackageVersion@@", appxVersion))
            .pipe(replace("@@AppxPackageDisplayName@@", product.nameLong))
            .pipe(
              replace("@@AppxPackageDescription@@", product.win32NameVersion),
            )
            .pipe(replace("@@ApplicationIdShort@@", product.win32RegValueName))
            .pipe(replace("@@ApplicationExe@@", product.nameShort + ".exe"))
            .pipe(
              replace(
                "@@FileExplorerContextMenuID@@",
                quality === "stable" ? "OpenWithCode" : "OpenWithCodeInsiders",
              ),
            )
            .pipe(
              replace(
                "@@FileExplorerContextMenuCLSID@@",
                (
                  product as {
                    win32ContextMenu?: Record<string, { clsid: string }>;
                  }
                ).win32ContextMenu![arch].clsid,
              ),
            )
            .pipe(
              replace(
                "@@FileExplorerContextMenuDLL@@",
                `${quality === "stable" ? "code" : "code_insider"}_explorer_command_${arch}.dll`,
              ),
            )
            .pipe(rename((f) => (f.dirname = `appx/manifest`))),
        );
      }
    } else if (platform === "linux") {
      result = merge(
        result,
        readFiles("src/resources/linux/bin/code.sh", { base: "." })
          .pipe(replace("@@PRODNAME@@", product.nameLong))
          .pipe(replace("@@APPNAME@@", product.applicationName))
          .pipe(rename("bin/" + product.applicationName)),
      );
    }

    result = inlineMeta(result, {
      targetPaths: getBootstrapEntryPointsForTarget("desktop").map(
        (entry) => `${entry}.js`,
      ),
      packageJson: manifest.contents.toString(),
    });

    await util.streamToPromise(result.pipe(writeFiles(destination)).resume());
  };
  task.taskName = `package-${platform}-${arch}`;
  return task;
}

function generateNodeCompileCacheTask(
  platform: string,
  destinationFolderName: string,
) {
  const outputDirectory = path.join(path.dirname(root), destinationFolderName);

  return () =>
    generateNodeCompileCache(
      platform,
      outputDirectory,
      util.getVersionedResourcesFolder(platform, commit!),
      product,
    );
}

const buildRoot = path.dirname(root);

const BUILD_TARGETS = [
  { platform: "win32", arch: "x64" },
  { platform: "win32", arch: "arm64" },
  { platform: "darwin", arch: "x64", opts: { stats: true } },
  { platform: "darwin", arch: "arm64", opts: { stats: true } },
  { platform: "linux", arch: "x64" },
  { platform: "linux", arch: "armhf" },
  { platform: "linux", arch: "arm64" },
];
BUILD_TARGETS.forEach((buildTarget) => {
  const dashed = (str: string) => (str ? `-${str}` : ``);
  const platform = buildTarget.platform;
  const arch = buildTarget.arch;
  const opts = buildTarget.opts;

  const [vscode, vscodeMin] = ["", "min"].map((minified) => {
    const sourceFolderName = bundleDirectory("desktop", !!minified);
    const destinationFolderName = `VSCode${dashed(platform)}${dashed(arch)}`;

    const packageTasks: task.Task[] = [
      compileNativeExtensionsBuildTask,
      util.rimraf(path.join(buildRoot, destinationFolderName)),
      packageTask(
        platform,
        arch,
        sourceFolderName,
        destinationFolderName,
        opts,
      ),
    ];

    if (platform === "win32") {
      packageTasks.push(() =>
        patchWin32Dependencies(
          path.join(buildRoot, destinationFolderName),
          path.join(
            util.getVersionedResourcesFolder("win32", commit!),
            "resources",
            "app",
          ),
        ),
      );
    }
    if (shouldGenerateNodeCompileCache(platform, arch, product)) {
      packageTasks.push(
        generateNodeCompileCacheTask(platform, destinationFolderName),
      );
    }

    const vscodeTaskCI = task.define(
      `vscode${dashed(platform)}${dashed(arch)}${dashed(minified)}-ci`,
      task.series(...packageTasks),
    );
    task.task(vscodeTaskCI);

    const esbuildBundleTask = task.define(
      `esbuild-bundle${dashed(platform)}${dashed(arch)}${dashed(minified)}`,
      () =>
        runBundle(
          "desktop",
          !!minified,
          minified && useCdnSourceMapsForPackagingTasks
            ? `${sourceMappingURLBase}/core`
            : undefined,
        ),
    );
    const vscodeTask = task.define(
      `vscode${dashed(platform)}${dashed(arch)}${dashed(minified)}`,
      task.series(
        copyCodiconsTask,
        cleanExtensionsBuildTask,
        compileNonNativeExtensionsBuildTask,
        compileExtensionMediaBuildTask,
        writeISODate("out-build"),
        esbuildBundleTask,
        vscodeTaskCI,
      ),
    );
    task.task(vscodeTask);

    return vscodeTask;
  });

  if (process.platform === platform && process.arch === arch) {
    task.task(task.define("vscode", task.series(vscode)));
    task.task(task.define("vscode-min", task.series(vscodeMin)));
  }
});

// #region nls

task.task(
  task.define(
    "vscode-translations-export",
    task.series(
      task.get("core-ci"),
      compileAllExtensionsBuildTask,
      function () {
        const pathToMetadata = "./out-build/nls.metadata.json";
        const extensions = fs.globSync(".build/extensions/*");
        const pathToSetup = "src/desktop/packaging/win32/i18n/messages.en.isl";

        return merge(
          readFiles(pathToMetadata).pipe(i18n.createXlfFilesForCoreBundle()),
          readFiles(pathToSetup).pipe(i18n.createXlfFilesForIsl()),
          Readable.from(extensions).pipe(i18n.createXlfFilesForExtensions()),
        ).pipe(writeFiles("../vscode-translations-export"));
      },
    ),
  ),
);

task.task("vscode-translations-import", function () {
  const { values: options } = parseArgs({
    options: {
      location: { type: "string", default: "../vscode-translations-import" },
    },
    strict: false,
  });
  return merge(
    [...i18n.defaultLanguages, ...i18n.extraLanguages].map((language) => {
      const id = language.id;
      return readFiles(`${options.location}/${id}/vscode-setup/messages.xlf`)
        .pipe(i18n.prepareIslFiles(language))
        .pipe(writeFiles(`./src/desktop/packaging/win32/i18n`));
    }),
  );
});

// #endregion
