/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseArgs } from 'node:util';

const flag = { type: 'boolean', default: false } as const;
const text = { type: 'string' } as const;
const list = { type: 'string', multiple: true } as const;

export function parseTestArgs(runner: 'node' | 'browser' | 'electron') {
    const options = {
        build: flag,
        help: { ...flag, short: 'h' },
        run: list,
        runList: text,
        runGlob: text,
        glob: text,
        runGrep: text,
        excludeRunGlob: text,
        grep: { ...text, short: 'g' },
        f: { ...text, short: 'f' },
        timeout: { ...text, short: 't' },
        reporter: { ...text, default: runner === 'browser' && process.platform === 'win32' ? 'list' : 'spec' },
        'reporter-options': { ...list, default: [] as string[] },
        tfs: text,
        'rerun-failed-files': text,
        workers: text,
        worker: text,
        workerDir: text,
        coverage: flag,
        coveragePath: text,
        coverageFormats: list,
        'per-test-coverage': flag,
        isolate: flag,
        testSplit: text,
        testShard: text,
        waitServer: text,
        'crash-reporter-directory': text,
        dev: flag,
        'dev-tools': flag,
        devTools: flag,
        browser: { ...list, default: ['chromium', 'firefox', 'webkit'] },
        sequential: flag,
        debug: flag,
        'debug-browser': flag,
        'stall-timeout': { ...text, default: '300' }
    };
    // Electron and the debugger also pass switches to the runner.
    const { values, positionals } = parseArgs({
        args: process.argv.slice(2),
        options,
        strict: false,
        allowNegative: true
    });
    for (const [name, option] of Object.entries(options)) {
        const value = values[name];
        if (option.type === 'boolean' && (value === 'true' || value === 'false')) {
            values[name] = value === 'true';
        } else if (value !== undefined && [value].flat().some((item) => typeof item !== option.type)) {
            throw new Error(`Invalid value for --${name}`);
        }
    }
    const args = values as ReturnType<typeof parseArgs<{ options: typeof options }>>['values'];
    return {
        ...args,
        _: positionals,
        grep: args.grep ?? args.f,
        runGlob: args.runGlob ?? args.glob ?? args.runGrep,
        dev: args.dev || args['dev-tools'] || args.devTools,
        debug: args.debug || args['debug-browser']
    };
}
