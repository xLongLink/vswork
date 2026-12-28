/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const sections = new Map<string, string>();

export function licenseSections(): ReadonlyMap<string, string> {
  if (!sections.size) {
    const text = readFileSync(
      path.join(root, "LICENSE.txt"),
      "utf8",
    ).replaceAll("\r\n", "\n");
    const parts = text.split(/^=== (.+) ===\n\n/m);
    for (let i = 1; i < parts.length; i += 2) {
      const name = parts[i];
      if (
        sections.has(name) ||
        !parts[i + 1].trim() ||
        name.includes("\\") ||
        name.split("/").includes("..")
      ) {
        throw new Error(`Invalid LICENSE.txt section: ${name}`);
      }
      sections.set(name, parts[i + 1].trimEnd() + "\n");
    }
  }
  return sections;
}

export function licenseSection(name: string): string {
  const text = licenseSections().get(name);
  if (!text) {
    throw new Error(`Missing LICENSE.txt section: ${name}`);
  }
  return text;
}

export function componentVersion(manifest: string, name: string): string {
  const { registrations } = JSON.parse(licenseSection(manifest));
  const version = registrations.find(
    (r: { component: { git?: { name: string } } }) =>
      r.component.git?.name === name,
  )?.version;
  if (!version) {
    throw new Error(`Missing ${name} version in ${manifest}`);
  }
  return version;
}

if (import.meta.main && process.argv[2] === "--package") {
  const directory = path.relative(root, process.cwd()).replaceAll("\\", "/");
  writeFileSync("LICENSE.txt", licenseSection(`${directory}/LICENSE.txt`));
} else if (import.meta.main) {
  const registrations = [];
  for (const [name, text] of licenseSections()) {
    if (path.basename(name) === "cgmanifest.json") {
      registrations.push(...JSON.parse(text).registrations);
    }
  }
  writeFileSync(
    path.join(root, "cgmanifest.json"),
    JSON.stringify({ registrations, version: 1 }, null, "\t") + "\n",
  );
  writeFileSync(
    path.join(root, "cglicenses.json"),
    licenseSection("cglicenses.json"),
  );
}
