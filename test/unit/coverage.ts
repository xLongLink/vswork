/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const fs = require("fs");
const path = require("path");
const iLibInstrument = require("istanbul-lib-instrument");
const iLibCoverage = require("istanbul-lib-coverage");
const iLibSourceMaps = require("istanbul-lib-source-maps");
const iLibReport = require("istanbul-lib-report");
const iReports = require("istanbul-reports");

const REPO_PATH = toUpperDriveLetter(path.join(__dirname, "../../"));

exports.initialize = function (loaderConfig: {
  nodeInstrumenter?: (contents: string, source: string) => string;
}) {
  const instrumenter = iLibInstrument.createInstrumenter();
  loaderConfig.nodeInstrumenter = function (contents, source) {
    if (path.matchesGlob(source, "**/{test,tests}/**")) {
      // tests don't get instrumented
      return contents;
    }
    // Try to find a .map file
    let map = undefined;
    try {
      map = JSON.parse(fs.readFileSync(`${source}.map`).toString());
    } catch (err) {
      // missing source map...
    }
    try {
      return instrumenter.instrumentSync(contents, source, map);
    } catch (e) {
      console.error(`Error instrumenting ${source}: ${e}`);
      throw e;
    }
  };
};

exports.createReport = function (
  isSingle: boolean,
  coveragePath?: string,
  formats?: string | string[],
) {
  const mapStore = iLibSourceMaps.createSourceMapStore();
  const coverageMap = iLibCoverage.createCoverageMap(
    (globalThis as typeof globalThis & { __coverage__?: unknown }).__coverage__,
  );
  return mapStore
    .transformCoverage(coverageMap)
    .then(
      (transformed: {
        data: Record<string, { path: string; data: { path: string } }>;
      }) => {
        // Paths come out all broken
        const newData = Object.create(null);
        Object.keys(transformed.data).forEach((file) => {
          const entry = transformed.data[file];
          const fixedPath = fixPath(entry.path);
          entry.data.path = fixedPath;
          newData[fixedPath] = entry;
        });
        transformed.data = newData;

        const context = iLibReport.createContext({
          dir:
            coveragePath ||
            path.join(REPO_PATH, `.build/coverage${isSingle ? "-single" : ""}`),
          coverageMap: transformed,
        });
        const tree = context.getTree("flat");

        const reports =
          formats ?? (isSingle ? ["lcovonly"] : ["json", "lcov", "html"]);
        for (const format of [reports].flat()) {
          tree.visit(iReports.create(format), context);
        }
      },
    );
};

function toUpperDriveLetter(str: string) {
  if (/^[a-z]:/.test(str)) {
    return str.charAt(0).toUpperCase() + str.substr(1);
  }
  return str;
}

function toLowerDriveLetter(str: string) {
  if (/^[A-Z]:/.test(str)) {
    return str.charAt(0).toLowerCase() + str.substr(1);
  }
  return str;
}

function fixPath(brokenPath: string) {
  const startIndex = brokenPath.lastIndexOf(REPO_PATH);
  if (startIndex === -1) {
    return toLowerDriveLetter(brokenPath);
  }
  return toLowerDriveLetter(brokenPath.substr(startIndex));
}
