/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from 'node:path';

import Mocha from 'mocha';

import { opts } from '../src/options.ts';

const suite = opts.web ? 'Browser Smoke Tests' : 'Desktop Smoke Tests';

const options: Mocha.MochaOptions = {
    color: true,
    timeout: 2 * 60 * 1000,
    slow: 30 * 1000,
    grep: opts.f || opts.g,
    failZero: opts['fail-zero']
};

if (process.env.BUILD_ARTIFACTSTAGINGDIRECTORY || process.env.GITHUB_WORKSPACE) {
    options.reporter = 'mocha-multi-reporters';
    options.reporterOptions = {
        reporterEnabled: 'spec, mocha-junit-reporter',
        mochaJunitReporterReporterOptions: {
            testsuitesTitle: `${suite} ${process.platform}`,
            mochaFile: join(
                process.env.BUILD_ARTIFACTSTAGINGDIRECTORY || process.env.GITHUB_WORKSPACE || import.meta.dirname,
                `test-results/${process.platform}-${process.arch}-${suite.toLowerCase().replace(/[^\w]/g, '-')}-results.xml`
            )
        }
    };
}

const mocha = new Mocha(options);
mocha.addFile('src/main.ts');

const topLevelSuiteStartTimes: Map<Mocha.Suite, number> = new Map();
const topLevelSuiteDurations: { title: string; duration: number }[] = [];

function isTopLevelSuite(suite: Mocha.Suite) {
    return !!suite.parent?.parent?.root && !suite.isPending();
}

function printTopLevelSuiteDurations() {
    if (!topLevelSuiteDurations.length) {
        return;
    }

    const lines = topLevelSuiteDurations
        .sort((a, b) => b.duration - a.duration)
        .map(({ title, duration }) => `${String(Math.round(duration / 1000)).padStart(6)}s  ${title}`);
    console.log(`\nSuite durations (shard balancing estimates are in test/smoke/src/shard.ts):\n${lines.join('\n')}\n`);
}

const runner = mocha.run((failures) => {
    printTopLevelSuiteDurations();

    // Indicate location of log files for further diagnosis
    if (failures) {
        const rootPath = join(import.meta.dirname, '..', '..', '..');
        const logPath = join(rootPath, '.build', 'logs');

        if (process.env.BUILD_ARTIFACTSTAGINGDIRECTORY) {
            console.log(`
###################################################################
#                                                                 #
# Logs are attached as build artefact and can be downloaded       #
# from the build Summary page (Summary -> Related -> N published) #
#                                                                 #
# Please also scan through attached crash logs in case the        #
# failure was caused by a native crash.                           #
#                                                                 #
# Show playwright traces on: https://trace.playwright.dev/        #
#                                                                 #
###################################################################
		`);
        } else if (process.env.GITHUB_WORKSPACE) {
            console.log(`
###################################################################
#                                                                 #
# Logs are attached as build artefact and can be downloaded       #
# from the build Summary page:                                    #
# - click on "Summary" in the top left corner                     #
# - scroll all the way down to "Artifacts"                        #
#                                                                 #
# Please also scan through attached crash logs in case the        #
# failure was caused by a native crash.                           #
#                                                                 #
# Show playwright traces on: https://trace.playwright.dev/        #
#                                                                 #
###################################################################
		`);
        } else {
            console.log(`
#############################################
#
# Log files of client & server are stored into
# '${logPath}'.
#
# Logs of the smoke test runner are stored into
# 'smoke-test-runner.log' in respective folder.
#
#############################################
		`);
        }
    }

    process.exit(failures ? -1 : 0);
});

runner.on('suite', (suite) => {
    if (isTopLevelSuite(suite)) {
        topLevelSuiteStartTimes.set(suite, Date.now());
    }
});
runner.on('suite end', (suite) => {
    const startTime = topLevelSuiteStartTimes.get(suite);
    if (startTime !== undefined) {
        topLevelSuiteDurations.push({ title: suite.title, duration: Date.now() - startTime });
    }
});
