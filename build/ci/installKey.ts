/* SPDX-License-Identifier: MIT */

import { $ } from "bun";
import { readFileSync } from "node:fs";
import { workspaceMembers, separateRoots } from "../npm/dirs.ts";
import { getElectronVersion } from "../lib/electronVersion.ts";

const paths = [
  "*package.json",
  "*bun.lock",
  "*bunfig.toml",
  "*.npmrc",
  "*.patch",
  "build/npm",
  "build/checksums",
  "build/lib/electron*",
  "build/lib/toolchain.ts",
  "build/docker/bun.Dockerfile",
  "build/docker/bunImage.ts",
  "build/ci/installKey.ts",
];
const inputs = await $`git ls-files -s -z -- ${paths}`.text();

const { packageManager } = JSON.parse(readFileSync("package.json", "utf8"));
const hashes = new Map(
  ["root", ...separateRoots].map((name) => [
    name,
    new Bun.CryptoHasher("sha256").update(
      `${Bun.version}:${packageManager}:${name}\0`,
    ),
  ]),
);
const manifests = new Set(
  workspaceMembers.map((dir) => (dir ? `${dir}/package.json` : "package.json")),
);
for (const entry of inputs.split("\0").filter(Boolean)) {
  const file = entry.slice(entry.indexOf("\t") + 1);
  if (
    file.startsWith("build/artcraft/patches/") ||
    /^build\/npm\/(update-all-grammars|update-distro|update-localization-extension|mixin-telemetry-docs)\.ts$/.test(
      file,
    )
  ) {
    continue;
  }
  const shared =
    file.startsWith("build/npm/") ||
    file.startsWith("build/lib/") ||
    file.startsWith("build/checksums/") ||
    file.startsWith("build/docker/") ||
    file === "build/ci/installKey.ts" ||
    file === ".npmrc" ||
    file.endsWith(".patch");
  const owner = manifests.has(file)
    ? "root"
    : (separateRoots.findLast((dir) => file.startsWith(`${dir}/`)) ?? "root");
  let value = entry;
  if (entry.startsWith("100644 ") && manifests.has(file)) {
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    const hooks = Object.keys(manifest.scripts ?? {}).filter((name) =>
      /^(pre|post)?(install|prepare)$/.test(name),
    );
    if (!hooks.length) {
      delete manifest.scripts;
    } else if (
      file === "package.json" &&
      hooks.length === 1 &&
      hooks[0] === "postinstall" &&
      manifest.scripts.postinstall === "bun build/npm/postinstall.ts"
    ) {
      // Unknown install hooks can call arbitrary scripts.
      manifest.scripts = { postinstall: manifest.scripts.postinstall };
    }
    value = `${file}\0${JSON.stringify(manifest)}`;
  }
  for (const [name, hash] of hashes) {
    if (shared || name === owner) {
      hash.update(value).update("\0");
    }
  }
}
// Bump the archive version for incompatible install or packing changes in prepare-linux.
for (const [name, hash] of hashes) {
  const key = name.split("/").pop();
  console.log(
    `${key}=installed-v3-ubuntu24-${process.arch}-${key}-${hash.digest("hex")}`,
  );
}
const { electronVersion, msBuildId } = getElectronVersion();
console.log(`electron=${electronVersion}-${msBuildId}`);
