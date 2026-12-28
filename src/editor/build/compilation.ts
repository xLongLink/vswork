/* SPDX-License-Identifier: MIT */

import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { BuildFile } from "../../../build/lib/buildFiles.ts";

export function compileEditor(src: string) {
  const rootDir = path.resolve(src);
  const config = ts.readConfigFile(
    path.join(rootDir, "tsconfig.json"),
    ts.sys.readFile,
  );
  const check = (diagnostics: readonly ts.Diagnostic[]) => {
    if (diagnostics.length)
      throw new Error(
        ts.formatDiagnostics(diagnostics, {
          getCurrentDirectory: process.cwd,
          getCanonicalFileName: (file) => file,
          getNewLine: () => "\n",
        }),
      );
  };
  if (config.error) check([config.error]);
  // The extracted tree includes worker entry points outside the editor project globs.
  const { fileNames, options, errors } = ts.parseJsonConfigFileContent(
    { ...config.config, include: ["**/*.ts"], exclude: [] },
    ts.sys,
    rootDir,
    {
      rootDir,
      inlineSources: true,
      sourceMap: true,
      sourceRoot: pathToFileURL(rootDir).href,
    },
  );
  check(errors);
  const program = ts.createProgram(fileNames, options);
  check(ts.getPreEmitDiagnostics(program));
  const outputs = new Map<string, string>();
  const result = program.emit(undefined, (name, text) =>
    outputs.set(name, text),
  );
  check(result.diagnostics);
  const files: BuildFile[] = [];
  for (const [name, text] of outputs) {
    if (!name.endsWith(".js")) continue;
    const file = new BuildFile({
      base: options.outDir,
      path: name,
      contents: Buffer.from(text),
    });
    file.sourceMap = JSON.parse(outputs.get(`${name}.map`)!);
    files.push(file);
  }
  return files;
}
