/* SPDX-License-Identifier: MIT */

import { $ } from "bun";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const [base] = process.argv.slice(2);
const changed = (
  await $`git diff --name-only --no-renames -z ${base} HEAD --`.text()
)
  .split("\0")
  .filter(Boolean);

const docs =
  /^(?:[^/]+\.md|docs\/.*\.(?:md|png|svg|jpg)|src\/resources\/readme\/.*\.(?:png|svg|jpg)|\.github\/(?:ISSUE_TEMPLATE\/.*|pull_request_template\.md))$/i;
const workflow = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const lightweight =
  changed.length > 0 &&
  changed.every(
    (file) =>
      docs.test(file) ||
      (workflow.test(file) && file !== ".github/workflows/checks.yml"),
  );
const build = changed.some((file) =>
  /^(?:build\/|tools\/|src\/[^/]+\/(?:build\/|packaging\/|package\.json$)|\.github\/workflows\/|[^/]+$)/.test(
    file,
  ),
);
const extensions = changed.some(
  (file) =>
    file.startsWith("src/extensions/") ||
    /^build\/scripts\/(test-integration|integration-test-suites)\.sh$/.test(
      file,
    ),
);
const extensionSuites = new Set<string>();
for (const file of changed) {
  const match =
    /^src\/extensions\/(github-authentication|git|git-base|configuration-editing|ipynb|emmet|terminal-suggest|notebook-renderers)\/src\/test\/.*\.test\.ts$/.exec(
      file,
    );
  if (!match || !existsSync(file)) {
    extensionSuites.clear();
    break;
  }
  extensionSuites.add(match[1]);
}
const artcraft = changed.some((file) =>
  /^(?:build\/artcraft|src\/workbench\/src\/contrib\/artcraft)\//.test(file),
);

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

const outputs = {
  lightweight,
  build,
  extensions,
  artcraft,
  extensionSuites: [...extensionSuites].join(","),
  client: changed.some(
    (file) =>
      file.startsWith("src/") ||
      file.endsWith("package.json") ||
      file.endsWith("bun.lock"),
  ),
  workflows: changed.some((file) => workflow.test(file)),
};
console.log(`${changed.length} changed paths`, outputs);
appendFileSync(
  process.env.GITHUB_OUTPUT!,
  Object.entries(outputs)
    .map(([key, value]) => `${key}=${value}\n`)
    .join(""),
);
