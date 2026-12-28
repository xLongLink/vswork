/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { through } from "./streams.ts";
import fs from "fs";
import { UTF8_BOM } from "../shared/transpile.ts";
import path from "path";
import {
  watchClient,
  watchProposals,
  watchExtensionPoints,
  watchCodicons,
} from "../shared/watchClient.ts";
import * as nls from "./nls.ts";
import { createReporter } from "./reporter.ts";
import * as util from "./util.ts";
import { BuildFile as File } from "./buildFiles.ts";
import * as task from "./task.ts";
import ts from "typescript";
import * as tsb from "./tsb/index.ts";
import {
  checkApiProposalNames,
  writeApiProposalNames,
} from "./apiProposalNames.ts";
import { writeExtensionPointNames } from "./extractExtensionPoints.ts";
import { copyCodicons } from "./prepareClient.ts";

const reporter = createReporter();

function getTypeScriptCompilerOptions(src: string): ts.CompilerOptions {
  const rootDir = path.join(import.meta.dirname, `../../${src}`);
  const options: ts.CompilerOptions = {};
  options.verbose = false;
  options.sourceMap = true;
  if (process.env["VSCODE_NO_SOURCEMAP"]) {
    // To be used by developers in a hurry
    options.sourceMap = false;
  }
  options.rootDir = rootDir;
  options.baseUrl = rootDir;
  options.sourceRoot = util.toFileUri(rootDir);
  options.newLine = /\r\n/.test(fs.readFileSync(import.meta.filename, "utf8"))
    ? 0
    : 1;
  return options;
}

export function createEditorCompile(src: string) {
  const projectPath = path.join(
    import.meta.dirname,
    "../../",
    src,
    "tsconfig.json",
  );
  const overrideOptions = {
    ...getTypeScriptCompilerOptions(src),
    inlineSources: true,
  };
  const compilation = tsb.create(projectPath, overrideOptions, (err) =>
    reporter(err),
  );

  function pipeline(
    input: NodeJS.ReadableStream,
    token?: util.ICancellationToken,
  ) {
    const tsFilter = util.filter((data) => /\.ts$/.test(data.path));
    const isUtf8Test = (f: File) => /(\/|\\)test(\/|\\).*utf8/.test(f.path);
    const noDeclarationsFilter = util.filter(
      (data) => !/\.d\.ts$/.test(data.path),
    );

    return input
      .pipe(
        through(function (file: File) {
          if (
            isUtf8Test(file) &&
            !file.contents.subarray(0, 3).equals(UTF8_BOM)
          ) {
            file.contents = Buffer.concat([UTF8_BOM, file.contents]);
          }
          this.push(file);
        }),
      )
      .pipe(tsFilter)
      .pipe(util.loadSourcemaps())
      .pipe(compilation(token))
      .pipe(noDeclarationsFilter)
      .pipe(nls.nls({ preserveEnglish: true }))
      .pipe(noDeclarationsFilter.restore)
      .pipe(
        through(function (file: File) {
          if (file.sourceMap) {
            file.sourceMap.file = path.basename(file.path);
            file.sourceMap.sourceRoot = overrideOptions.sourceRoot;
            this.push(
              new File({
                base: file.base,
                path: file.path + ".map",
                contents: Buffer.from(JSON.stringify(file.sourceMap)),
              }),
            );
          }
          this.push(file);
        }),
      )
      .pipe(tsFilter.restore)
      .pipe(reporter.end(true));
  }
  return pipeline;
}

export const watchTypeCheckTask = task.define(
  "watch-typecheck-src",
  watchClient,
);

export const checkApiProposalNamesTask = task.define(
  "check-api-proposal-names",
  async () => {
    checkApiProposalNames(process.cwd());
  },
);

export const compileApiProposalNamesTask = task.define(
  "compile-api-proposal-names",
  async () => {
    writeApiProposalNames();
  },
);

export const compileExtensionPointNamesTask = task.define(
  "compile-extension-point-names",
  async () => {
    writeExtensionPointNames();
  },
);

export const watchExtensionPointNamesTask = task.define(
  "watch-extension-point-names",
  watchExtensionPoints,
);
export const watchApiProposalNamesTask = task.define(
  "watch-api-proposal-names",
  watchProposals,
);

export const copyCodiconsTask = task.define("copy-codicons", async () => {
  copyCodicons();
});
task.task(copyCodiconsTask);

export const watchCodiconsTask = task.define("watch-codicons", watchCodicons);
task.task(watchCodiconsTask);
