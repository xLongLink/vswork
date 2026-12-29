/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { importAMDNodeModule } from '../../src/amdX.js';
import * as filters from '../../src/common/filters.js';
import { FileAccess } from '../../src/common/network.js';

const patterns = ['cci', 'ida', 'pos', 'CCI', 'enbled', 'callback', 'gGame', 'cons', 'zyx', 'aBc'];

const _enablePerf = false;

function perfSuite(name: string, callback: (this: Mocha.Suite) => void) {
    if (_enablePerf) {
        suite(name, callback);
    }
}

function setupData() {
    let data: string[];
    suiteSetup(async () => {
        const uri = FileAccess.asBrowserUri('vs/base/test/common/filters.perf.data').toString(true);
        ({ data } = await importAMDNodeModule<typeof import('./filters.perf.data.js')>(uri, ''));

        console.log(
            `Matching ${data.length} items against ${patterns.length} patterns (${data.length * patterns.length} operations) `
        );
    });
    return () => data;
}

perfSuite('Performance - fuzzyMatch', function () {
    const getData = setupData();
    function perfTest(name: string, match: filters.FuzzyScorer) {
        test(name, () => {
            const data = getData();
            const t1 = Date.now();
            let count = 0;
            for (let i = 0; i < 2; i++) {
                for (const pattern of patterns) {
                    const patternLow = pattern.toLowerCase();
                    for (const item of data) {
                        count += 1;
                        match(pattern, patternLow, 0, item, item.toLowerCase(), 0);
                    }
                }
            }
            const d = Date.now() - t1;
            console.log(name, `${d}ms, ${Math.round(count / d) * 15}/15ms, ${Math.round(count / d)}/1ms`);
        });
    }

    perfTest('fuzzyScore', filters.fuzzyScore);
    perfTest('fuzzyScoreGraceful', filters.fuzzyScoreGraceful);
    perfTest('fuzzyScoreGracefulAggressive', filters.fuzzyScoreGracefulAggressive);
});

perfSuite('Performance - IFilter', function () {
    const getData = setupData();

    function perfTest(name: string, match: filters.IFilter) {
        test(name, () => {
            const data = getData();
            const t1 = Date.now();
            let count = 0;
            for (let i = 0; i < 2; i++) {
                for (const pattern of patterns) {
                    for (const item of data) {
                        count += 1;
                        match(pattern, item);
                    }
                }
            }
            const d = Date.now() - t1;
            console.log(name, `${d}ms, ${Math.round(count / d) * 15}/15ms, ${Math.round(count / d)}/1ms`);
        });
    }

    perfTest('matchesFuzzy', filters.matchesFuzzy);
    perfTest('matchesFuzzy2', filters.matchesFuzzy2);
    perfTest('matchesPrefix', filters.matchesPrefix);
    perfTest('matchesContiguousSubString', filters.matchesContiguousSubString);
    perfTest('matchesCamelCase', filters.matchesCamelCase);
});
