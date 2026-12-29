/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRequire } from 'node:module';
import path from 'node:path';

import FullJsonStreamReporter from './fullJsonStreamReporter.ts';

const require = createRequire(import.meta.url);
type Reporter = new (runner: NodeJS.EventEmitter, options: { reporterOptions: Record<string, string> }) => object;

function loadReporter(name: string): Reporter {
    const reporter: unknown = require(name);
    if (!isReporter(reporter)) throw new TypeError(`Invalid reporter: ${name}`);
    return reporter;
}

function isReporter(value: unknown): value is Reporter {
    return typeof value === 'function';
}

function parseReporterOption(value: string): [string, string][] {
    const r = /^([^=]+)=(.*)$/.exec(value);
    return r ? [[r[1], r[2]]] : [];
}

export function importMochaReporter(name: string) {
    if (name === 'full-json-stream') {
        return FullJsonStreamReporter;
    }

    const reporterPath = path.join(path.dirname(require.resolve('mocha')), 'lib', 'reporters', name);
    return loadReporter(reporterPath);
}

export function applyReporter(
    runner: NodeJS.EventEmitter,
    argv: { reporter: string; 'reporter-options': string | string[] }
) {
    let Reporter: Reporter;
    try {
        Reporter = importMochaReporter(argv.reporter);
    } catch {
        try {
            Reporter = loadReporter(argv.reporter);
        } catch {
            Reporter = importMochaReporter(process.platform === 'win32' ? 'list' : 'spec');
            console.warn(`could not load reporter: ${argv.reporter}, using ${Reporter.name}`);
        }
    }

    const options = argv['reporter-options'];
    const reporterOptions = Object.fromEntries([options].flat().flatMap(parseReporterOption));
    return new Reporter(runner, { reporterOptions });
}
