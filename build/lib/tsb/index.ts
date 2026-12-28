/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { through } from "../streams.ts";
import * as builder from "./builder.ts";
import ts from "typescript";
import { dirname } from "path";
import { strings } from "./utils.ts";

export function create(
  projectPath: string,
  existingOptions: Partial<ts.CompilerOptions>,
  onError: (message: string) => void,
) {
  function printDiagnostic(diag: ts.Diagnostic | Error): void {
    if (diag instanceof Error) {
      onError(diag.message);
    } else if (!diag.file || !diag.start) {
      onError(ts.flattenDiagnosticMessageText(diag.messageText, "\n"));
    } else {
      const lineAndCh = diag.file.getLineAndCharacterOfPosition(diag.start);
      onError(
        strings.format(
          "{0}({1},{2}): {3}",
          diag.file.fileName,
          lineAndCh.line + 1,
          lineAndCh.character + 1,
          ts.flattenDiagnosticMessageText(diag.messageText, "\n"),
        ),
      );
    }
  }

  const parsed = ts.readConfigFile(projectPath, ts.sys.readFile);
  if (parsed.error) {
    printDiagnostic(parsed.error);
    return () => through(() => {});
  }

  const cmdLine = ts.parseJsonConfigFileContent(
    parsed.config,
    ts.sys,
    dirname(projectPath),
    existingOptions,
  );
  if (cmdLine.errors.length > 0) {
    cmdLine.errors.forEach(printDiagnostic);
    return () => through(() => {});
  }

  const compiler = builder.createTypeScriptBuilder(
    { logFn: () => {} },
    projectPath,
    cmdLine,
  );
  return (token?: builder.CancellationToken) =>
    through(compiler.file, function (done) {
      compiler
        .build((file) => this.push(file), printDiagnostic, token)
        .then(() => done(), done);
    });
}
