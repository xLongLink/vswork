/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//@ts-check
'use strict';

const paths = require('path');
const { globSync } = require('node:fs');
// Linux: prevent a weird NPE when mocha on Linux requires the window size from the TTY
// Since we are not running in a tty environment, we just implement the method statically
const tty = require('tty');
// @ts-ignore
if (!tty.getWindowSize) {
    // @ts-ignore
    tty.getWindowSize = function () {
        return [80, 75];
    };
}
const Mocha = require('mocha');

let mocha = new Mocha({ ui: 'tdd', color: true });

exports.configure = function configure(opts) {
    if (process.env.MOCHA_GREP) {
        opts.grep = process.env.MOCHA_GREP;
    }
    mocha = new Mocha(opts);
};

exports.run = function run(testsRoot, clb) {
    // Enable source map support
    require('source-map-support').install();

    try {
        const files = globSync('**/*.test.js', { cwd: testsRoot }).sort((a, b) => a.localeCompare(b));
        for (const file of files) {
            mocha.addFile(paths.join(testsRoot, file));
        }
        mocha.run((failures) => clb(null, failures));
    } catch (error) {
        clb(error);
    }
};
