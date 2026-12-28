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
import { gunzipSync } from "node:zlib";
import * as path from "path";
import { Readable } from "stream";
import { merge, mapStreamSync } from "../../../build/lib/streams.ts";
import * as util from "../../../build/lib/util.ts";
import { getVersion } from "../../../build/lib/getVersion.ts";
import * as task from "../../../build/lib/task.ts";
import { inlineMeta } from "../../../build/lib/inlineMeta.ts";
import { computeNLSMetadataHash } from "../../../build/lib/nlsMetadata.ts";
import product from "../../../product.json" with { type: "json" };
import {
  getProductionDependencies,
  toPackagedLayout,
} from "../../../build/lib/dependencies.ts";
import { readISODate, writeISODate } from "../../../build/lib/date.ts";
import {
  BuildFile as File,
  readFiles,
  writeFiles,
} from "../../../build/lib/buildFiles.ts";
import packageJson from "../../../package.json" with { type: "json" };
import { untar } from "../../../build/lib/util.ts";
import * as fs from "fs";
import { patchWin32Dependencies } from "../../../build/lib/win32Resources.ts";
import {
  compileApiProposalNamesTask,
  copyCodiconsTask,
} from "../../../build/lib/compilation.ts";
import {
  cleanExtensionsBuildTask,
  compileNonNativeExtensionsBuildTask,
  compileNativeExtensionsBuildTask,
  compileExtensionMediaBuildTask,
} from "../../extensions/build/tasks.mts";
import { runBundle } from "../../../build/bundle/run.ts";
import {
  bundleDirectory,
  getBootstrapEntryPointsForTarget,
} from "../../../build/bundle/targets.ts";
import { fetchUrls } from "../../../build/lib/fetch.ts";
import { getRipgrepExcludeFilter } from "../../../build/lib/ripgrep.ts";
import { getServerNodeVersion } from "../../../build/lib/node.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const commit = getVersion(REPO_ROOT);
const BUILD_ROOT = path.dirname(REPO_ROOT);
const REMOTE_FOLDER = path.join(REPO_ROOT, "build/runtimes/server");

// Targets

const BUILD_TARGETS = [
  { platform: "win32", arch: "x64" },
  { platform: "win32", arch: "arm64" },
  { platform: "darwin", arch: "x64" },
  { platform: "darwin", arch: "arm64" },
  { platform: "linux", arch: "x64" },
  { platform: "linux", arch: "arm64" },
  { platform: "alpine", arch: "arm64" },
  // legacy: we use to ship only one alpine so it was put in the arch, but now we ship
  // multiple alpine images and moved to a better model (alpine as the platform)
  { platform: "linux", arch: "alpine" },
];

const nodeVersion = getServerNodeVersion(REPO_ROOT);
const nodeChecksums: Readonly<Record<string, string>> = {
  "darwin-arm64":
    "ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd",
  "darwin-x64":
    "977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7",
  "linux-arm64":
    "261af2af250dfd7e9f25cf151d1b2713a0adf8f10a9ad116c4947f68627affe8",
  "linux-x64":
    "061ec3e3062115705b56b51fa9cc330ab50d34b6969387d4e4b1a50c6809acc2",
  "win32-arm64":
    "172e320db179ce416fc012b96b9917dacfb442beb081de57c4deaed7b5a24644",
  "win32-x64":
    "86fc4785327db5f5c7558dc6156c543b433c313e813a222e088086222ab4afa6",
};
const alpineDigest =
  "sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5";

function extractAlpineNode(arch: string) {
  const {
    stdout: contents,
    success,
    stderr,
  } = Bun.spawnSync([
    "docker",
    "run",
    "--rm",
    "--platform",
    arch === "arm64" ? "linux/arm64" : "linux/amd64",
    `node:${nodeVersion}-alpine@${alpineDigest}`,
    "/bin/sh",
    "-c",
    'cat "$(command -v node)"',
  ]);
  if (!success) {
    throw new Error(`Failed to extract Node from Docker: ${stderr}`);
  }
  return Readable.from([new File({ path: "node", contents, mode: 0o755 })]);
}

// WSL1 binfmt_elf rejects PT_LOAD segments with p_align > PAGE_SIZE (0x1000).
// Node 24 linux-x64 ships an `lpstub` LOAD segment aligned to 2 MiB for hugepage
// remapping; clamp it so the binary still loads under WSL1.
function patchElfLoadAlign(): NodeJS.ReadWriteStream {
  return mapStreamSync<File, File>((file) => {
    if (!file.contents || !Buffer.isBuffer(file.contents)) {
      return file;
    }
    const buf = file.contents;
    if (buf.length < 64) {
      return file;
    }
    if (
      buf[0] !== 0x7f ||
      buf[1] !== 0x45 ||
      buf[2] !== 0x4c ||
      buf[3] !== 0x46
    ) {
      return file;
    }
    if (buf[4] !== 2 /* ELFCLASS64 */ || buf[5] !== 1 /* ELFDATA2LSB */) {
      return file;
    }
    const e_phoff = Number(buf.readBigUInt64LE(0x20));
    const e_phentsize = buf.readUInt16LE(0x36);
    const e_phnum = buf.readUInt16LE(0x38);
    if (e_phentsize !== 56) {
      return file;
    }
    const PT_LOAD = 1;
    const MAX_ALIGN = 0x1000n;
    for (let i = 0; i < e_phnum; i++) {
      const off = e_phoff + i * e_phentsize;
      if (off + e_phentsize > buf.length) {
        break;
      }
      if (buf.readUInt32LE(off) !== PT_LOAD) {
        continue;
      }
      if (buf.readBigUInt64LE(off + 48) > MAX_ALIGN) {
        buf.writeBigUInt64LE(MAX_ALIGN, off + 48);
      }
    }
    return file;
  });
}

BUILD_TARGETS.forEach(({ platform, arch }) => {
  task.task(
    task.define(`node-${platform}-${arch}`, () => {
      const nodePath = path.join(
        ".build",
        "node",
        `v${nodeVersion}`,
        `${platform}-${arch}`,
      );

      const executable = platform === "win32" ? "node.exe" : "node";
      if (!fs.existsSync(path.join(nodePath, executable))) {
        return nodejs(platform, arch).pipe(writeFiles(nodePath));
      }

      return Promise.resolve(null);
    }),
  );
});

if (
  BUILD_TARGETS.some(
    ({ platform, arch }) =>
      platform === process.platform && arch === process.arch,
  )
) {
  task.task("node", task.get(`node-${process.platform}-${process.arch}`));
}

function decompressNode() {
  return mapStreamSync<File, File>((file) => {
    file.contents = gunzipSync(file.contents);
    return file;
  });
}

function nodejs(platform: string, arch: string): NodeJS.ReadableStream {
  if (nodeVersion !== "24.22.3") {
    throw new Error(
      `Update server runtime checksums for Node.js ${nodeVersion}`,
    );
  }
  if (platform === "alpine" || arch === "alpine") {
    return extractAlpineNode(arch === "alpine" ? "x64" : arch);
  }
  const name =
    platform === "win32"
      ? `win-${arch}/node.exe`
      : `node-v${nodeVersion}-${platform}-${arch}.tar.gz`;
  const checksumSha256 = nodeChecksums[`${platform}-${arch}`];
  if (!checksumSha256) {
    throw new Error(`No pinned SHA-256 for Node.js ${nodeVersion}/${name}`);
  }
  const archive = fetchUrls(`/dist/v${nodeVersion}/${name}`, {
    base: "https://nodejs.org",
    checksumSha256,
  });
  if (platform === "win32") {
    return archive.pipe(rename("node.exe"));
  }
  const downloaded = archive
    .pipe(decompressNode())
    .pipe(untar())
    .pipe(filter("**/node"))
    .pipe(util.setExecutableBit("**"))
    .pipe(rename("node"));
  return platform === "linux" && arch === "x64"
    ? downloaded.pipe(patchElfLoadAlign())
    : downloaded;
}

function packageTask(
  type: string,
  platform: string,
  arch: string,
  sourceFolderName: string,
  destinationFolderName: string,
) {
  const destination = path.join(BUILD_ROOT, destinationFolderName);

  return () => {
    const src = readFiles(sourceFolderName + "/**", { base: "." })
      .pipe(
        rename(function (path) {
          path.dirname = path.dirname!.replace(
            new RegExp("^" + sourceFolderName),
            "out",
          );
        }),
      )
      .pipe(util.setExecutableBit(["**/*.sh"]))
      .pipe(filter(["**", "!**/*.{js,css}.map"]));

    const workspaceExtensionPoints = ["debuggers", "jsonValidation"];
    const isUIExtension = (manifest: {
      extensionKind?: string | string[];
      main?: string;
      contributes?: Record<string, unknown>;
    }) => {
      // A single kind in an array, such as `["ui"]`, means the same as that kind as a string
      const extensionKind =
        Array.isArray(manifest.extensionKind) &&
        manifest.extensionKind.length === 1
          ? manifest.extensionKind[0]
          : manifest.extensionKind;
      switch (extensionKind) {
        case "ui":
          return true;
        case "workspace":
          return false;
        default: {
          if (manifest.main) {
            return false;
          }
          if (
            manifest.contributes &&
            Object.keys(manifest.contributes).some(
              (key) => workspaceExtensionPoints.indexOf(key) !== -1,
            )
          ) {
            return false;
          }
          // Default is UI Extension
          return true;
        }
      }
    };
    const localWorkspaceExtensions = fs
      .globSync("src/extensions/*/package.json", { cwd: REPO_ROOT })
      .sort()
      .filter((extensionPath) => {
        if (type === "reh-web") {
          return true; // web: ship all extensions for now
        }

        // Skip shipping UI extensions because the client side will have them anyways
        // and they'd just increase the download without being used
        const manifest = JSON.parse(
          fs.readFileSync(path.join(REPO_ROOT, extensionPath)).toString(),
        );
        return !isUIExtension(manifest);
      })
      .map((extensionPath) => path.basename(path.dirname(extensionPath)))
      .filter(
        (name) =>
          name !== "copilot" &&
          name !== "vscode-api-tests" &&
          name !== "vscode-test-resolver",
      );
    const builtInExtensions: Array<{
      name: string;
      platforms?: string[];
      clientOnly?: boolean;
    }> = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, "product.json"), "utf8"),
    ).builtInExtensions;
    const marketplaceExtensions = builtInExtensions
      .filter(
        (entry) => !entry.platforms || new Set(entry.platforms).has(platform),
      )
      .filter((entry) => !entry.clientOnly)
      .map((entry) => entry.name);
    const extensionPaths = [
      ...localWorkspaceExtensions,
      ...marketplaceExtensions,
    ].map((name) => `.build/extensions/${name}/**`);

    const extensions = readFiles(extensionPaths, { base: ".build", dot: true });
    const extensionsCommonDependencies = readFiles(
      ".build/extensions/node_modules/**",
      { base: ".build", dot: true },
    );
    const sources = merge(src, extensions, extensionsCommonDependencies).pipe(
      filter(["**", "!**/*.{js,css}.map"], { dot: true }),
    );

    let version = packageJson.version;
    const quality = (product as typeof product & { quality?: string }).quality;

    if (quality && quality !== "stable") {
      version += "-" + quality;
    }

    const name = product.nameShort;

    const manifest = readManifest("build/runtimes/server/package.json", {
      name,
      version,
      dependencies: undefined,
      optionalDependencies: undefined,
      type: "module",
    });
    const productFile = readManifest("product.json", {
      commit,
      nlsMetadataHash: computeNLSMetadataHash(
        path.join(REPO_ROOT, sourceFolderName),
        commit,
      ),
      date: readISODate(sourceFolderName),
      version,
    });

    const license = readFiles(["build/runtimes/server/LICENSE"], {
      base: "build/runtimes/server",
      allowEmpty: true,
    });

    const productionDependencies = getProductionDependencies(REMOTE_FOLDER);
    const dependenciesSrc = productionDependencies
      .map((d) => path.relative(REPO_ROOT, d.source))
      .map((d) => [`${d}/**`, `!${d}/**/{test,tests}/**`, `!${d}/.bin/**`])
      .flat();
    const cleanedDeps = readFiles(dependenciesSrc, {
      base: "build/runtimes/server",
      dot: true,
    })
      .pipe(toPackagedLayout(productionDependencies))
      // filter out unnecessary files, no source maps in server build
      .pipe(filter(["**", "!**/package-lock.json", "!**/*.{js,css}.map"]))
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
    const deps = cleanedDeps
      .pipe(filter(getRipgrepExcludeFilter(platform, arch)))
      .pipe(util.updateDependencySourceMaps());

    const nodePath = `.build/node/v${nodeVersion}/${platform}-${arch}`;
    const node = readFiles(`${nodePath}/**`, { base: nodePath, dot: true });

    const web =
      type === "reh-web"
        ? readFiles(
            [
              "src/resources/server/favicon.ico",
              "src/resources/server/code-192.png",
              "src/resources/server/code-512.png",
              "src/resources/server/manifest.json",
            ],
            { base: "src" },
          )
        : Readable.from([]);

    let result: NodeJS.ReadWriteStream = merge(
      Readable.from([manifest, productFile]),
      license,
      sources,
      deps,
      node,
      web,
    );

    if (platform === "win32") {
      result = merge(
        result,
        readFiles("src/resources/server/bin/remote-cli/code.cmd", { base: "." })
          .pipe(replace("@@VERSION@@", version))
          .pipe(replace("@@COMMIT@@", commit || ""))
          .pipe(replace("@@APPNAME@@", product.applicationName))
          .pipe(rename(`bin/remote-cli/${product.applicationName}.cmd`)),
        readFiles("src/resources/server/bin/helpers/browser.cmd", { base: "." })
          .pipe(replace("@@VERSION@@", version))
          .pipe(replace("@@COMMIT@@", commit || ""))
          .pipe(replace("@@APPNAME@@", product.applicationName))
          .pipe(rename(`bin/helpers/browser.cmd`)),
        readFiles("src/resources/server/bin/code-server.cmd", {
          base: ".",
        }).pipe(rename(`bin/${product.serverApplicationName}.cmd`)),
      );
    } else if (
      platform === "linux" ||
      platform === "alpine" ||
      platform === "darwin"
    ) {
      result = merge(
        result,
        readFiles(
          `src/resources/server/bin/remote-cli/${platform === "darwin" ? "code-darwin.sh" : "code-linux.sh"}`,
          { base: "." },
        )
          .pipe(replace("@@VERSION@@", version))
          .pipe(replace("@@COMMIT@@", commit || ""))
          .pipe(replace("@@APPNAME@@", product.applicationName))
          .pipe(rename(`bin/remote-cli/${product.applicationName}`))
          .pipe(util.setExecutableBit()),
        readFiles(
          `src/resources/server/bin/helpers/${platform === "darwin" ? "browser-darwin.sh" : "browser-linux.sh"}`,
          { base: "." },
        )
          .pipe(replace("@@VERSION@@", version))
          .pipe(replace("@@COMMIT@@", commit || ""))
          .pipe(replace("@@APPNAME@@", product.applicationName))
          .pipe(rename(`bin/helpers/browser.sh`))
          .pipe(util.setExecutableBit()),
        readFiles(
          `src/resources/server/bin/${platform === "darwin" ? "code-server-darwin.sh" : "code-server-linux.sh"}`,
          { base: "." },
        )
          .pipe(rename(`bin/${product.serverApplicationName}`))
          .pipe(util.setExecutableBit()),
      );
    }

    if (platform === "linux" || platform === "alpine") {
      result = merge(
        result,
        readFiles(
          `src/resources/server/bin/helpers/check-requirements-linux.sh`,
          { base: "." },
        )
          .pipe(rename(`bin/helpers/check-requirements.sh`))
          .pipe(util.setExecutableBit()),
      );
    }

    result = inlineMeta(result, {
      targetPaths: getBootstrapEntryPointsForTarget(
        type === "reh" ? "server" : "server-web",
      ).map((entry) => `${entry}.js`),
      packageJson: manifest.contents.toString(),
    });

    return result.pipe(writeFiles(destination));
  };
}

["reh", "reh-web"].forEach((type) => {
  const target = type === "reh" ? "server" : "server-web";
  const esbuildBundleTask = task.define(`esbuild-vscode-${type}`, () =>
    runBundle(target, false),
  );
  const esbuildBundleMinTask = task.define(`esbuild-vscode-${type}-min`, () =>
    runBundle(
      target,
      true,
      `https://main.vscode-cdn.net/sourcemaps/${commit}/core`,
    ),
  );

  BUILD_TARGETS.forEach((buildTarget) => {
    const dashed = (str: string) => (str ? `-${str}` : ``);
    const platform = buildTarget.platform;
    const arch = buildTarget.arch;

    ["", "min"].forEach((minified) => {
      const sourceFolderName = bundleDirectory(target, !!minified);
      const destinationFolderName = `vscode-${type}${dashed(platform)}${dashed(arch)}`;

      const packageTasks: task.Task[] = [
        compileNativeExtensionsBuildTask,
        task.get(`node-${platform}-${arch}`),
        util.rimraf(path.join(BUILD_ROOT, destinationFolderName)),
        packageTask(
          type,
          platform,
          arch,
          sourceFolderName,
          destinationFolderName,
        ),
      ];

      if (platform === "win32") {
        packageTasks.push(() =>
          patchWin32Dependencies(path.join(BUILD_ROOT, destinationFolderName)),
        );
      }

      const serverTaskCI = task.define(
        `vscode-${type}${dashed(platform)}${dashed(arch)}${dashed(minified)}-ci`,
        task.series(...packageTasks),
      );
      task.task(serverTaskCI);

      const serverTask = task.define(
        `vscode-${type}${dashed(platform)}${dashed(arch)}${dashed(minified)}`,
        task.series(
          copyCodiconsTask,
          compileApiProposalNamesTask,
          cleanExtensionsBuildTask,
          compileNonNativeExtensionsBuildTask,
          compileExtensionMediaBuildTask,
          writeISODate("out-build"),
          minified ? esbuildBundleMinTask : esbuildBundleTask,
          serverTaskCI,
        ),
      );
      task.task(serverTask);
      if (platform === process.platform && arch === process.arch && minified) {
        task.task(`vscode-${type}-min`, serverTask);
      }
    });
  });
});
