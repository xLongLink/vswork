/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from "fs";
import path from "path";
import * as tss from "./treeshaking.ts";
import { scanDependencies } from "../../../build/lib/scanDependencies.ts";

export function extractEditor(
  options: tss.ITreeShakingOptions & {
    destRoot: string;
    tsOutDir: string;
    additionalFilesToCopyOut?: string[];
  },
): void {
  const tsConfig = JSON.parse(
    fs
      .readFileSync(path.join(options.sourcesRoot, "tsconfig.monaco.json"))
      .toString(),
  );
  let compilerOptions: { [key: string]: any };
  if (tsConfig.extends) {
    const extendedConfig = JSON.parse(
      fs
        .readFileSync(path.join(options.sourcesRoot, tsConfig.extends))
        .toString(),
    );
    compilerOptions = Object.assign(
      {},
      extendedConfig.compilerOptions,
      tsConfig.compilerOptions,
    );
    delete tsConfig.extends;
  } else {
    compilerOptions = tsConfig.compilerOptions;
  }
  tsConfig.compilerOptions = compilerOptions;
  tsConfig.compilerOptions.sourceMap = true;
  tsConfig.compilerOptions.outDir = options.tsOutDir;

  compilerOptions.noEmit = false;
  compilerOptions.noUnusedLocals = false;
  compilerOptions.preserveConstEnums = false;
  compilerOptions.declaration = false;

  options.compilerOptions = compilerOptions;

  console.log(
    `Running tree shaker with shakeLevel ${tss.toStringShakeLevel(options.shakeLevel)}`,
  );

  // Take the extra included .d.ts files from `tsconfig.monaco.json`
  options.typings = (tsConfig.include as string[]).filter((includedFile) =>
    /\.d\.ts$/.test(includedFile),
  );

  const writeOutputFile = (fileName: string, contents: string | Buffer) => {
    const relative = path.relative(
      options.sourcesRoot,
      path.resolve(options.sourcesRoot, fileName),
    );
    if (
      relative === ".." ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative) ||
      relative.split(path.sep).includes("node_modules")
    ) {
      return;
    }
    const destination = path.join(options.destRoot, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, contents);
  };
  const result = tss.shake(options);
  for (const fileName in result) {
    if (result.hasOwnProperty(fileName)) {
      let fileContents = result[fileName];
      // Replace .ts? with .js? in new URL() patterns
      fileContents = fileContents.replace(
        /(new\s+URL\s*\(\s*['"`][^'"`]*?)\.ts(\?[^'"`]*['"`])/g,
        "$1.js$2",
      );
      writeOutputFile(fileName, fileContents);
    }
  }
  const copied: { [fileName: string]: boolean } = {};
  const copyFile = (fileName: string, toFileName?: string) => {
    if (copied[fileName]) {
      return;
    }
    copied[fileName] = true;

    writeOutputFile(
      toFileName ?? fileName,
      fs.readFileSync(path.resolve(options.sourcesRoot, fileName)),
    );
  };
  for (const fileName in result) {
    if (result.hasOwnProperty(fileName)) {
      const { imports } = scanDependencies(fileName, result[fileName]);
      for (let i = imports.length - 1; i >= 0; i--) {
        let importedFilePath = imports[i];
        if (/(^\.\/)|(^\.\.\/)/.test(importedFilePath)) {
          importedFilePath = path.join(
            path.dirname(fileName),
            importedFilePath,
          );
        }

        if (/\.css$/.test(importedFilePath)) {
          transportCSS(importedFilePath, copyFile, writeOutputFile);
        } else {
          const pathToCopy = path.join(options.sourcesRoot, importedFilePath);
          if (
            fs.existsSync(pathToCopy) &&
            !fs.statSync(pathToCopy).isDirectory()
          ) {
            copyFile(importedFilePath);
          }
        }
      }
    }
  }

  delete tsConfig.compilerOptions.moduleResolution;
  writeOutputFile("tsconfig.json", JSON.stringify(tsConfig, null, "\t"));

  options.additionalFilesToCopyOut?.forEach((file) => {
    copyFile(file);
  });

  copyFile("typings/css.d.ts");
  copyFile(
    "../node_modules/@vscode/tree-sitter-wasm/wasm/web-tree-sitter.d.ts",
    "@vscode/tree-sitter-wasm.d.ts",
  );
}

function transportCSS(
  module: string,
  enqueue: (module: string) => void,
  write: (path: string, contents: string | Buffer) => void,
): boolean {
  if (!/\.css/.test(module)) {
    return false;
  }

  const fileContents = fs.readFileSync(module).toString();
  const inlineResources = "base64"; // see https://github.com/microsoft/monaco-editor/issues/148

  const newContents = _rewriteOrInlineUrls(
    fileContents,
    inlineResources === "base64",
  );
  write(module, newContents);
  return true;

  function _rewriteOrInlineUrls(
    contents: string,
    forceBase64: boolean,
  ): string {
    return _replaceURL(contents, (url) => {
      const fontMatch = url.match(/^(.*)\.ttf(\?.*)?$/);
      if (fontMatch) {
        const relativeFontPath = `${fontMatch[1]}.ttf`; // trim the optional query parameter
        const fontPath = path.join(path.dirname(module), relativeFontPath);
        enqueue(fontPath);
        return relativeFontPath;
      }

      const imagePath = path.join(path.dirname(module), url);
      const fileContents = fs.readFileSync(imagePath);
      const MIME = /\.svg$/.test(url) ? "image/svg+xml" : "image/png";
      let DATA = ";base64," + fileContents.toString("base64");

      if (!forceBase64 && /\.svg$/.test(url)) {
        // .svg => url encode as explained at https://codepen.io/tigt/post/optimizing-svgs-in-data-uris
        const newText = fileContents
          .toString()
          .replace(/"/g, "'")
          .replace(/</g, "%3C")
          .replace(/>/g, "%3E")
          .replace(/&/g, "%26")
          .replace(/#/g, "%23")
          .replace(/\s+/g, " ");
        const encodedData = "," + newText;
        if (encodedData.length < DATA.length) {
          DATA = encodedData;
        }
      }
      return '"data:' + MIME + DATA + '"';
    });
  }

  function _replaceURL(
    contents: string,
    replacer: (url: string) => string,
  ): string {
    // Use ")" as the terminator as quotes are oftentimes not used at all
    return contents.replace(
      /url\(\s*([^\)]+)\s*\)?/g,
      (_: string, ...matches: string[]) => {
        let url = matches[0];
        // Eliminate starting quotes (the initial whitespace is not captured)
        if (url.charAt(0) === '"' || url.charAt(0) === "'") {
          url = url.substring(1);
        }
        // The ending whitespace is captured
        while (
          url.length > 0 &&
          (url.charAt(url.length - 1) === " " ||
            url.charAt(url.length - 1) === "\t")
        ) {
          url = url.substring(0, url.length - 1);
        }
        // Eliminate ending quotes
        if (
          url.charAt(url.length - 1) === '"' ||
          url.charAt(url.length - 1) === "'"
        ) {
          url = url.substring(0, url.length - 1);
        }

        if (
          !_startsWith(url, "data:") &&
          !_startsWith(url, "http://") &&
          !_startsWith(url, "https://")
        ) {
          url = replacer(url);
        }

        return "url(" + url + ")";
      },
    );
  }

  function _startsWith(haystack: string, needle: string): boolean {
    return (
      haystack.length >= needle.length &&
      haystack.substr(0, needle.length) === needle
    );
  }
}
