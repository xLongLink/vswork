/* SPDX-License-Identifier: MIT */

import { file, Glob, write } from "bun";
import { copyFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import packageJson from "../../../package.json" with { type: "json" };
import product from "../../../product.json" with { type: "json" };
import { writeApiProposalNames } from "../../../build/lib/apiProposalNames.ts";
import { createGlobFilter } from "../../../build/lib/changedFiles.ts";
import { writeISODate } from "../../../build/lib/date.ts";
import { getFlatProductionDependencies } from "../../../build/lib/dependencies.ts";
import { runBundle } from "../../../build/bundle/run.ts";
import { bundleDirectory } from "../../../build/bundle/targets.ts";
import { getVersion } from "../../../build/lib/getVersion.ts";
import { copyCodicons } from "../../../build/lib/prepareClient.ts";
import {
  mapWithConcurrency,
  MAX_CONCURRENT_FILE_OPERATIONS,
  UTF8_BOM,
} from "@vswork/build/transpile";
import { packageWebExtensions } from "../../extensions/build/package.mts";

const root = path.resolve(import.meta.dirname, "../../..");
const runtime = path.join(root, "build/runtimes/web");
const destination = path.resolve(root, "../vscode-web");
const assets = new Glob("**/*");

async function packageWeb(bundle: string) {
  const files = new Map<string, string>();
  const includeAsset = createGlobFilter(["**", "!**/*.{js,css}.map"]);
  for (const [cwd, prefix] of [
    [bundle, "out"],
    [".build/web/extensions", "extensions"],
  ]) {
    for (const relative of assets.scanSync({
      cwd,
      dot: prefix === "extensions",
      followSymlinks: true,
    })) {
      if (includeAsset(relative)) {
        files.set(path.join(prefix, relative), path.join(cwd, relative));
      }
    }
  }

  const includeDependency = createGlobFilter(
    [
      "**",
      "!**/node_modules/**/*.{txt,json,md,ts,js.map,mjs.map}",
      "!**/node_modules/**/{LICENSE,CONTRIBUTORS}",
      "!**/node_modules/**/{docs,example,examples}/**",
      "!**/node_modules/jschardet/index.js",
      "!**/node_modules/jschardet/src/**",
      "!**/node_modules/jschardet/dist/jschardet.js",
      "!**/node_modules/vscode-textmate/webpack.config.js",
      "!**/node_modules/@xterm/xterm/src/**",
      "!**/node_modules/@xterm/addon-{clipboard,image,ligatures,progress,search,unicode11,webgl}/{src,out}/**",
      "!**/node_modules/@xterm/addon-search/fixtures/**",
      "!**/node_modules/@microsoft/{1ds-core-js,1ds-post-js,applicationinsights-core-js,applicationinsights-shims}/**",
      "!**/node_modules/vsda/**",
      "**/node_modules/@vscode/vscode-languagedetection/model/**",
      "**/node_modules/@vscode/tree-sitter-wasm/wasm/**",
      "**/node_modules/@microsoft/1ds-core-js/{dist,bundle}/ms.core.min.js",
      "**/node_modules/@microsoft/1ds-post-js/{dist,bundle}/ms.post.min.js",
      "**/node_modules/@microsoft/applicationinsights-core-js/browser/applicationinsights-core-js.min.js",
      "**/node_modules/@microsoft/applicationinsights-shims/dist/umd/applicationinsights-shims.min.js",
      "**/node_modules/vsda/rust/web/**",
      "!**/package-lock.json",
      "!**/{test,tests}/**",
      "!node_modules/**/node_modules/**",
    ],
    false,
  );
  for (const { source, folder, base } of getFlatProductionDependencies(
    runtime,
  )) {
    const prefix = path.relative(base, folder);
    for (const relative of assets.scanSync({ cwd: source })) {
      const target = path.join(prefix, relative).replaceAll("\\", "/");
      if (includeDependency(target)) {
        files.set(target, path.join(source, relative));
      }
    }
  }
  for (const name of [
    "favicon.ico",
    "manifest.json",
    "code-192.png",
    "code-512.png",
  ]) {
    files.set(name, path.join(root, "src/resources/server", name));
  }
  const license = path.join(root, "build/runtimes/LICENSE");
  if (await file(license).exists()) {
    files.set("LICENSE", license);
  }

  const manifest = await file(path.join(runtime, "package.json")).json();
  const quality = (product as { quality?: string }).quality;
  const version =
    quality && quality !== "stable"
      ? `${packageJson.version}-${quality}`
      : packageJson.version;
  Object.assign(manifest, { name: product.nameShort, version, type: "module" });
  await rm(destination, { recursive: true, force: true, maxRetries: 5 });
  await write(
    path.join(destination, "package.json"),
    JSON.stringify(manifest, null, 2),
  );
  await mapWithConcurrency(
    [...files],
    MAX_CONCURRENT_FILE_OPERATIONS,
    async ([relative, source]) => {
      const target = path.join(destination, relative);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(source, target);
      // Strip the UTF-8 BOM without decoding binary assets.
      const input = file(source);
      if (UTF8_BOM.equals(await input.slice(0, UTF8_BOM.length).bytes())) {
        await write(target, await input.slice(UTF8_BOM.length).bytes());
      }
    },
  );
}

export async function buildWeb(minify: boolean, ci: boolean) {
  if (!ci) {
    writeApiProposalNames();
    await writeISODate("out-build")();
  }
  copyCodicons();
  await packageWebExtensions();
  const sourceMaps = minify
    ? `https://main.vscode-cdn.net/sourcemaps/${getVersion(root)}/core`
    : undefined;
  await runBundle("web", minify, sourceMaps);
  await packageWeb(bundleDirectory("web", minify));
}

if (import.meta.main) {
  process.chdir(root);
  await buildWeb(
    process.argv.includes("--minify"),
    process.argv.includes("--ci"),
  );
}
