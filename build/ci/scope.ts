/* SPDX-License-Identifier: MIT */

import { $ } from "bun";
import { appendFileSync, existsSync, globSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { moduleRoots } from "../shared/layout.ts";

const docs =
  /^(?:[^/]+\.md|docs\/.*\.(?:md|png|svg|jpg)|src\/resources\/readme\/.*\.(?:png|svg|jpg)|\.github\/(?:ISSUE_TEMPLATE\/.*|pull_request_template\.md))$/i;
const workflow = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const cwd = resolve(import.meta.dirname, "../..");

export function selectSuites(changed: string[]) {
  const paths = changed.filter(
    (file) =>
      !docs.test(file) &&
      (!workflow.test(file) || file === ".github/workflows/checks.yml"),
  );
  const lightweight = changed.length > 0 && paths.length === 0;
  const components = new Set<string>();
  let full = changed.length === 0;
  for (const file of paths) {
    const [root, name] = file.split("/");
    if (root !== "src" || name === "core") {
      full = true;
    } else if (name === "artcraft") {
      components.add("workbench");
    } else if (
      moduleRoots.has(name) ||
      name === "extensions" ||
      name === "cli"
    ) {
      components.add(name);
    } else {
      full = true;
    }
  }
  const directories = full
    ? []
    : [...components]
        .filter((name) => moduleRoots.has(name))
        .map((name) => `src/${name}/tests`);
  const suites = lightweight ? [] : ["quality"];
  if (
    full ||
    directories.some((dir) => globSync(`${dir}/**/*.test.ts`, { cwd }).length)
  ) {
    suites.push("node", "electron");
  }
  if (
    full ||
    directories.some(
      (dir) => globSync(`${dir}/**/*.integrationTest.ts`, { cwd }).length,
    )
  ) {
    suites.push("integration");
  }
  if (
    full ||
    paths.some((file) =>
      /^src\/[^/]+\/(build\/|packaging\/|package\.json$)/.test(file),
    )
  ) {
    suites.push("build");
  }
  if (full || components.has("web")) suites.push("web");
  if (full || components.has("cli")) suites.push("cli");
  return {
    lightweight,
    suites,
    directories: directories.join(" "),
    extensions: full || components.has("extensions"),
    artcraft:
      full ||
      paths.some((file) =>
        /^src\/(?:artcraft|workbench\/src\/contrib\/artcraft)\//.test(file),
      ),
    workflows: changed.some((file) => workflow.test(file)),
  };
}

if (import.meta.main) {
  const [base] = process.argv.slice(2);
  const changed = base
    ? (await $`git diff --name-only --no-renames -z ${base} HEAD --`.text())
        .split("\0")
        .filter(Boolean)
    : [];
  if (base) {
    await $`git diff --check ${base} HEAD --`;
    for (const file of changed.filter(
      (file) => docs.test(file) && file.endsWith(".md") && existsSync(file),
    )) {
      for (const [, link] of readFileSync(file, "utf8").matchAll(
        /\]\(([^()\s#?]+)(?:[?#][^)]*)?\)/g,
      )) {
        if (
          !/^(?:[a-z]+:|\/)/i.test(link) &&
          !existsSync(resolve(dirname(file), decodeURIComponent(link)))
        ) {
          throw new Error(`${file}: missing local link ${link}`);
        }
      }
    }
  }
  const outputs = selectSuites(changed);
  console.log(`${changed.length} changed paths`, outputs);
  appendFileSync(
    process.env.GITHUB_OUTPUT!,
    Object.entries(outputs)
      .map(
        ([key, value]) =>
          `${key}=${Array.isArray(value) ? JSON.stringify(value) : value}\n`,
      )
      .join(""),
  );
}
