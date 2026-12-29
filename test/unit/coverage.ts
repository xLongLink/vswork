/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'node:fs';
import path from 'node:path';

import iLibCoverage from 'istanbul-lib-coverage';
import iLibInstrument from 'istanbul-lib-instrument';
import iLibReport from 'istanbul-lib-report';
import iLibSourceMaps from 'istanbul-lib-source-maps';
import iReports from 'istanbul-reports';

declare global {
    var __coverage__: unknown;
}

const REPO_PATH = toUpperDriveLetter(path.join(import.meta.dirname, '../../'));

export function initialize(loaderConfig: { nodeInstrumenter?: (contents: string, source: string) => string }) {
    const instrumenter = iLibInstrument.createInstrumenter();
    loaderConfig.nodeInstrumenter = function (contents, source) {
        if (path.matchesGlob(source, '**/{test,tests}/**')) {
            // tests don't get instrumented
            return contents;
        }
        // Try to find a .map file
        let map: unknown;
        try {
            map = JSON.parse(fs.readFileSync(`${source}.map`).toString());
        } catch {
            // missing source map...
        }
        try {
            return instrumenter.instrumentSync(contents, source, map);
        } catch (e) {
            console.error(`Error instrumenting ${source}: ${e}`);
            throw e;
        }
    };
}

export async function createReport(isSingle: boolean, coveragePath?: string, formats?: string | string[]) {
    const mapStore = iLibSourceMaps.createSourceMapStore();
    const coverageMap = iLibCoverage.createCoverageMap(globalThis.__coverage__);
    const transformed = await mapStore.transformCoverage(coverageMap);
    // Paths come out all broken
    const newData: typeof transformed.data = {};
    Object.setPrototypeOf(newData, null);
    for (const entry of Object.values(transformed.data)) {
        const fixedPath = fixPath(entry.path);
        entry.data.path = fixedPath;
        newData[fixedPath] = entry;
    }
    transformed.data = newData;

    const context = iLibReport.createContext({
        dir: coveragePath || path.join(REPO_PATH, `.build/coverage${isSingle ? '-single' : ''}`),
        coverageMap: transformed
    });
    const tree = context.getTree('flat');

    const reports = formats ?? (isSingle ? ['lcovonly'] : ['json', 'lcov', 'html']);
    for (const format of [reports].flat()) {
        tree.visit(iReports.create(format), context);
    }
}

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
