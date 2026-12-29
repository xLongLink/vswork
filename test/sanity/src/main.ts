/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import os from 'os';

import { setup as setupCliTests } from './cli.test.js';
import { TestContext } from './context.js';
import { setup as setupDesktopTests } from './desktop.test.js';
import { setup as setupDevTunnelTests } from './devTunnel.test.js';
import { options } from './options.js';
import { setup as setupServerTests } from './server.test.js';
import { setup as setupServerWebTests } from './serverWeb.test.js';
import { setup as setupWSLTests } from './wsl.test.js';

if (!options.commit) {
    throw new Error('--commit is required');
}

if (options.quality !== 'stable' && options.quality !== 'insider' && options.quality !== 'exploration') {
    throw new Error('--quality must be stable, insider or exploration');
}

const context = new TestContext({
    quality: options.quality,
    commit: options.commit,
    verbose: options.verbose,
    cleanup: options.cleanup,
    checkSigning: options['signing-check'],
    headlessBrowser: options.headless,
    downloadOnly: !options.detection,
    screenshotsDir: options['screenshots-dir'],
    crashDumpsDir: options['crash-dumps-dir'],
    artifactsDir: options['artifacts-dir'],
    setuidSandbox: options['setuid-sandbox']
});

context.log(`Arguments: ${process.argv.slice(2).join(' ')}`);
context.log(`Platform: ${os.platform()}, Architecture: ${os.arch()}`);
context.log(`Capabilities: ${Array.from(context.capabilities).join(', ')}`);

beforeEach(function () {
    context.consoleOutputs = [];
    (this.currentTest! as { consoleOutputs?: string[] }).consoleOutputs = context.consoleOutputs;
});

setupCliTests(context);
setupDesktopTests(context);
setupServerTests(context);
setupServerWebTests(context);
setupWSLTests(context);
setupDevTunnelTests(context);
