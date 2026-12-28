/* SPDX-License-Identifier: MIT */

import path from "node:path";

import packageJson from "../../package.json" with { type: "json" };
import product from "../../product.json" with { type: "json" };
import {
  packageNativeExtensions,
  packageWebExtensions,
  prepareExtensions,
} from "../../src/extensions/build/package.mts";
import { writeApiProposalNames } from "../lib/apiProposalNames.ts";
import { writeISODate } from "../lib/date.ts";
import { getVersion } from "../lib/getVersion.ts";
import { copyCodicons } from "../lib/prepareClient.ts";
import { runBundle } from "./run.ts";
import { bundleDirectory } from "./targets.ts";

export const webAssets = [
  "favicon.ico",
  "manifest.json",
  "code-192.png",
  "code-512.png",
];

export async function prepareDistribution(
  target: "web" | "server" | "server-web",
) {
  const commit = getVersion(path.resolve(import.meta.dirname, "../.."));
  const quality = (product as { quality?: string }).quality;
  const version =
    quality && quality !== "stable"
      ? `${packageJson.version}-${quality}`
      : packageJson.version;
  writeApiProposalNames();
  if (target !== "server") copyCodicons();
  await writeISODate("out-build");
  if (target === "web") {
    await packageWebExtensions();
  } else {
    await prepareExtensions();
  }
  await runBundle(
    target,
    true,
    `https://main.vscode-cdn.net/sourcemaps/${commit}/core`,
  );
  if (target !== "web") await packageNativeExtensions();
  return { commit, version, bundle: bundleDirectory(target, true) };
}
