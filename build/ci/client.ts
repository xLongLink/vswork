/* SPDX-License-Identifier: MIT */

import { $, CryptoHasher, file, write } from "bun";
import { getGitCommitDate } from "../lib/date.ts";
import { copyCodicons } from "../lib/prepareClient.ts";
import { transpileClient } from "../shared/index.ts";
import { browserLibraries } from "../npm/browserLibraries.ts";
import {
  isClientSource,
  applyIncrementalClientChanges,
} from "../shared/transpile.ts";

const manifest = file(".build/client-files.json");
const previous = new Map<string, string>(
  (await manifest.exists()) ? await manifest.json() : [],
);
const isClientFile = (file: string) =>
  isClientSource(file) &&
  !file.endsWith("/") &&
  !file.includes("/.") &&
  !file.includes("/node_modules/");
const current = new Map<string, string>();
const index = await $`git ls-files -s -z -- src`.text();
for (const entry of index.split("\0").filter(Boolean)) {
  const tab = entry.indexOf("\t");
  const file = entry.slice(tab + 1);
  if (isClientFile(file)) {
    current.set(file, entry.slice(0, tab));
  }
}
for (const entry of browserLibraries) {
  const source = `${entry}.js`;
  current.set(
    source,
    CryptoHasher.hash("sha256", await file(source).bytes(), "hex"),
  );
}
if (
  previous.size &&
  (await file("out/date").exists()) &&
  [...previous.keys()].every(isClientFile)
) {
  const changed = [...current.keys()].filter(
    (file) => current.get(file) !== previous.get(file),
  );
  for (const file of previous.keys()) {
    if (!current.has(file)) {
      changed.push(file);
    }
  }
  console.log(`Updating ${changed.length} client files`);
  await applyIncrementalClientChanges(process.cwd(), "out", changed);
  await write("out/date", getGitCommitDate());
} else {
  copyCodicons();
  await transpileClient("out");
}
await write(manifest, JSON.stringify([...current]));
