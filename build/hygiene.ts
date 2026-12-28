/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { once } from "node:events";
import { Readable } from "stream";
import { through, merge } from "./lib/streams.ts";
import { BuildFile, readFiles } from "./lib/buildFiles.ts";
import {
  all,
  copyrightFilter,
  indentationFilter,
  stylelintFilter,
  tsFormattingFilter,
  unicodeFilter,
} from "./filters.ts";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  createGlobFilter,
  checkNoNewJavaScriptFiles,
  getChangedFilesScope,
  getHygieneScope,
} from "./lib/changedFiles.ts";
import { checkFormatting } from "./lib/formatter.ts";
import stylelintStream from "./stylelint.ts";

const copyrightHeaderLines = [
  "/*---------------------------------------------------------------------------------------------",
  " *  Copyright (c) Microsoft Corporation. All rights reserved.",
  " *  Licensed under the MIT License. See License.txt in the project root for license information.",
  " *--------------------------------------------------------------------------------------------*/",
];

interface BuildFileWithLines extends BuildFile {
  __lines: string[];
}

function filter(globs: readonly string[]) {
  const matches = createGlobFilter(globs, false);
  return through(function (file: BuildFile) {
    if (matches(file.relative)) {
      this.push(file);
    }
  });
}

export function hygieneFiles(files: readonly string[]): NodeJS.ReadableStream {
  return files.length
    ? readFiles([...files], { base: ".", allowEmpty: true }).pipe(filter(all))
    : Readable.from([]);
}

/**
 * Main hygiene function that runs checks on files
 */
export function hygiene(
  some: NodeJS.ReadableStream | string[] | undefined,
): NodeJS.ReadWriteStream {
  const started = Date.now();
  const requestedPaths = Array.isArray(some) ? some : undefined;
  const scope = requestedPaths
    ? `${requestedPaths.length} requested path${requestedPaths.length === 1 ? "" : "s"}`
    : some
      ? "provided file stream"
      : "full repository";
  console.log(`Starting hygiene (${scope})...`);
  let errorCount = 0;

  const checkedFiles = new Set<string>();
  const productJson = through(function (file: BuildFile) {
    if (
      file.relative !== "product.json" ||
      process.env["BUILD_SOURCEVERSION"]
    ) {
      this.push(file);
      return;
    }
    checkedFiles.add(file.relative);
    const product = JSON.parse(file.contents.toString("utf8"));

    if (
      product.extensionsGallery &&
      product.extensionsGallery.serviceUrl !==
        "https://open-vsx.org/vscode/gallery"
    ) {
      console.error("product.json: Expected the Open VSX extension gallery");
      errorCount++;
    }

    this.push(file);
  });

  const checkUnicode = createGlobFilter(unicodeFilter, false);
  const unicode = through(function (file: BuildFileWithLines) {
    if (!checkUnicode(file.relative)) {
      this.push(file);
      return;
    }
    checkedFiles.add(file.relative);
    const lines = file.contents.toString("utf8").split(/\r\n|\r|\n/);
    file.__lines = lines;
    const allowInComments = lines.some((line) =>
      /allow-any-unicode-comment-file/.test(line),
    );
    let skipNext = false;
    lines.forEach((line, i) => {
      if (/allow-any-unicode-next-line/.test(line)) {
        skipNext = true;
        return;
      }
      if (skipNext) {
        skipNext = false;
        return;
      }
      // If unicode is allowed in comments, trim the comment from the line
      if (allowInComments) {
        if (line.match(/\s+(\*)/)) {
          // Naive multi-line comment check
          line = "";
        } else {
          const index = line.indexOf("//");
          line = index === -1 ? line : line.substring(0, index);
        }
      }
      // Please do not add symbols that resemble ASCII letters!
      const m =
        /([^\t\n\r\x20-\x7E⊃⊇✔︎✓🎯🧪✍️⚠️🛑🔴🚗🚙🚕🎉✨❗⇧⌥⌘×÷¦⋯…↑↓￫→←↔⟷—·•●◆▼⟪⟫┌└├⏎↩√φ]+)/g.exec(
          line,
        );
      if (m) {
        console.error(
          file.relative +
            `(${i + 1},${m.index + 1}): Unexpected unicode character: "${m[0]}" (charCode: ${m[0].charCodeAt(0)}). To suppress, use // allow-any-unicode-next-line`,
        );
        errorCount++;
      }
    });

    this.push(file);
  });

  const indentation = through(function (file: BuildFileWithLines) {
    const lines =
      file.__lines || file.contents.toString("utf8").split(/\r\n|\r|\n/);
    file.__lines = lines;
    if (/\.[cm]?[jt]sx?$/.test(file.path)) {
      this.push(file);
      return;
    }

    lines.forEach((line, i) => {
      if (/^\s*$/.test(line)) {
        // empty or whitespace lines are OK
      } else if (/^[\t]*[^\s]/.test(line)) {
        // good indent
      } else if (/^[\t]* \*/.test(line)) {
        // block comment using an extra space
      } else {
        console.error(
          file.relative + "(" + (i + 1) + ",1): Bad whitespace indentation",
        );
        errorCount++;
      }
    });

    this.push(file);
  });

  const copyrights = through(function (file: BuildFileWithLines) {
    const lines = file.__lines;

    const spdx =
      file.relative === "Makefile"
        ? "# SPDX-License-Identifier: MIT"
        : "/* SPDX-License-Identifier: MIT */";
    if (
      lines[0] !== spdx &&
      !copyrightHeaderLines.every((line, i) => lines[i] === line)
    ) {
      console.error(file.relative + ": Missing or invalid MIT license header");
      errorCount++;
    }

    this.push(file);
  });

  const formatPaths: string[] = [];
  const formatting = through(
    function (file: BuildFile) {
      formatPaths.push(file.relative.replace(/\\/g, "/"));
      this.push(file);
    },
    function (done) {
      if (!checkFormatting(formatPaths)) {
        console.error("Run bun run format to fix formatting.");
        errorCount++;
      }
      done();
    },
  );

  const input = Array.isArray(some)
    ? hygieneFiles(some)
    : (some ?? readFiles([...all], { base: ".", allowEmpty: true }));
  const sourceFilter = filter([
    "**",
    "!**/*.{snap,snap.actual,patch}",
    "!**/yarn.lock",
    "!**/*.{pdf,pptx,xlsx,dxf,ecproj,fcproj}",
    "!**/*.*craft",
  ]);
  const trackCheckedFile = () =>
    through(function (file: BuildFile) {
      checkedFiles.add(file.relative);
      this.push(file);
    });

  const result = input
    .pipe(sourceFilter)
    .pipe(productJson)
    .pipe(unicode)
    .pipe(filter(indentationFilter))
    .pipe(trackCheckedFile())
    .pipe(indentation)
    .pipe(filter(copyrightFilter))
    .pipe(trackCheckedFile())
    .pipe(copyrights);

  const streams: NodeJS.ReadWriteStream[] = [
    result
      .pipe(filter(tsFormattingFilter))
      .pipe(trackCheckedFile())
      .pipe(formatting),
  ];

  streams.push(
    result
      .pipe(filter(stylelintFilter))
      .pipe(trackCheckedFile())
      .pipe(
        stylelintStream(
          (message: string, isError: boolean) => {
            if (isError) {
              console.error(message);
              errorCount++;
            } else {
              console.warn(message);
            }
          },
          false,
          false,
        ),
      ),
  );

  let count = 0;
  return merge(...streams)
    .pipe(
      through(
        function (data: unknown) {
          count++;
          if (process.env["TRAVIS"] && count % 10 === 0) {
            process.stdout.write(".");
          }
          this.push(data);
        },
        function (done) {
          process.stdout.write("\n");
          console.log(
            `Hygiene checked ${checkedFiles.size} file${checkedFiles.size === 1 ? "" : "s"} in ${Date.now() - started}ms.`,
          );
          if (requestedPaths && checkedFiles.size === 0) {
            done(
              new Error(
                `No hygiene-eligible files matched the requested paths: ${requestedPaths.join(", ")}`,
              ),
            );
          } else if (errorCount > 0) {
            done(
              new Error(
                `Hygiene failed with ${errorCount} errors. Check build/hygiene.ts.`,
              ),
            );
          } else {
            done();
          }
        },
      ),
    )
    .resume();
}

function readManifest(file: string) {
  return JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, "..", file), "utf8"),
  );
}

export function checkPackages() {
  const {
    values: { "changed-since": base },
  } = parseArgs({
    options: { "changed-since": { type: "string" } },
    strict: false,
  });
  if (base !== undefined && (typeof base !== "string" || !base)) {
    throw new Error("--changed-since requires a git revision.");
  }
  const root = readManifest("package.json");
  for (const file of [
    "build/runtimes/server/package.json",
    "build/runtimes/web/package.json",
    "build/package.json",
  ]) {
    const manifest = readManifest(file);
    for (const group of ["dependencies", "devDependencies"]) {
      for (const [name, version] of Object.entries(manifest[group] ?? {})) {
        const expected = root[group]?.[name];
        if (expected && expected !== version) {
          throw new Error(
            `The dependency ${name} in '${file}' (${version}) is different than in the root package.json (${expected})`,
          );
        }
      }
    }
  }
  checkNoNewJavaScriptFiles(base);
  return base;
}

export async function runHygiene() {
  const base = checkPackages();
  const scope = base ? getChangedFilesScope(base, getHygieneScope) : undefined;
  if (scope?.kind === "full") {
    console.log(
      `Hygiene: checking the full repository because ${scope.reason}.`,
    );
  } else if (scope) {
    console.log(
      `Hygiene: checking ${scope.files.length} file${scope.files.length === 1 ? "" : "s"} (${scope.reason}).`,
    );
  }
  const input = scope?.kind === "files" ? hygieneFiles(scope.files) : undefined;
  await once(hygiene(input), "end");
}

if (import.meta.main) {
  const paths = process.argv.slice(2);
  if (paths.length && !paths[0].startsWith("--")) {
    await once(hygiene(paths), "end");
  } else {
    await runHygiene();
  }
}
