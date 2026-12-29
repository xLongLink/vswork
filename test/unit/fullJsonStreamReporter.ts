/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import Mocha from 'mocha';
import Base from 'mocha/lib/reporters/base.js';

const { EVENT_TEST_BEGIN, EVENT_TEST_PASS, EVENT_TEST_FAIL, EVENT_RUN_BEGIN, EVENT_RUN_END } = Mocha.Runner.constants;

type Runnable = Pick<Mocha.Runnable, 'title' | 'fullTitle' | 'duration'> & { currentRetry(): number };
type Failure = Error & {
    actual?: unknown;
    expected?: unknown;
    actualJSON?: string;
    expectedJSON?: string;
    snapshotPath?: string;
};

/**
 * Similar to the mocha JSON stream, but includes additional information
 * on failure. Specifically, the mocha json-stream does not include unmangled
 * expected versus actual results.
 *
 * Writes a superset of the data that json-stream normally would.
 */
export default class FullJsonStreamReporter extends Base {
    private lastEvent?: Promise<void>;

    constructor(runner: NodeJS.EventEmitter & { total?: number }, options: Mocha.MochaOptions) {
        super(runner, options);

        const total = runner.total;
        runner.once(EVENT_RUN_BEGIN, () => this.writeEvent(['start', { total }]));
        runner.once(EVENT_RUN_END, () => this.writeEvent(['end', this.stats]));

        // custom coverage events:
        runner.on('coverage init', (c) => this.writeEvent(['coverageInit', c]));
        runner.on('coverage increment', (context: object, coverage: unknown) =>
            this.writeEvent(['coverageIncrement', { ...context, coverage }])
        );

        runner.on(EVENT_TEST_BEGIN, (test: Runnable) => this.writeEvent(['testStart', clean(test)]));
        runner.on(EVENT_TEST_PASS, (test: Runnable) => this.writeEvent(['pass', clean(test)]));
        runner.on(EVENT_TEST_FAIL, (test: Runnable, err: Failure) => {
            const { actual, expected, actualJSON, expectedJSON, snapshotPath, message, stack } = err;
            this.writeEvent([
                'fail',
                {
                    ...clean(test),
                    actual,
                    expected,
                    actualJSON,
                    expectedJSON,
                    snapshotPath,
                    err: message,
                    stack: stack || null
                }
            ]);
        });
    }

    drain() {
        return Promise.resolve(this.lastEvent);
    }

    writeEvent(event: unknown[]) {
        this.lastEvent = new Promise<void>((resolve) => {
            process.stdout.write(JSON.stringify(event) + '\n', () => resolve());
        });
    }
}

const clean = (test: Runnable) => ({
    title: test.title,
    fullTitle: test.fullTitle(),
    duration: test.duration,
    currentRetry: test.currentRetry()
});
