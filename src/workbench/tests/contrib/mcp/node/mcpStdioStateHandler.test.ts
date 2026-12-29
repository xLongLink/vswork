/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import { spawn } from 'child_process';
import { once } from 'events';

import { isWindows } from '@vswork/core/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';

import { McpStdioStateHandler } from '../../../../src/contrib/mcp/node/mcpStdioStateHandler.js';

// Must be comfortably larger than the time it takes to spawn the helper shell
// script that signals the process tree, otherwise SIGKILL can race SIGTERM.
const GRACE_TIME = 1000;

suite('McpStdioStateHandler', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function run(code: string) {
        const logService = store.add(new NullLogService());
        const child = spawn(process.execPath, ['-e', code], {
            stdio: 'pipe',
            env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
        });

        return {
            child,
            handler: store.add(new McpStdioStateHandler(child, (message) => logService.debug(message), GRACE_TIME)),
            output: new Promise<string>((resolve, reject) => {
                let output = '';
                child.stderr.setEncoding('utf-8').on('data', (data: string) => {
                    output += data;
                });
                child.stdout.setEncoding('utf-8').on('data', (data: string) => {
                    output += data;
                });
                child.on('error', reject);
                child.on('close', () => resolve(output));
            })
        };
    }

    test.skip('stdin ends process', async () => {
        // TODO: https://github.com/microsoft/vscode/issues/330134
        const { child, handler, output } = run(`
			const data = require('fs').readFileSync(0, 'utf-8');
			process.stdout.write('Data received: ' + data);
			process.on('SIGTERM', () => process.stdout.write('SIGTERM received'));
		`);

        await new Promise<void>((r) => {
            child.stdin.write('Hello MCP!', () => r());
        });
        handler.stop();
        const result = await output;
        assert.strictEqual(result.trim(), 'Data received: Hello MCP!');
    });

    if (!isWindows) {
        test.skip('sigterm after grace', async () => {
            // TODO@connor4312 https://github.com/microsoft/vscode/issues/330134
            const { handler, output } = run(`
			setInterval(() => {}, 1000);
			process.stdin.on('end', () => process.stdout.write('stdin ended\\n'));
			process.stdin.resume();
			process.on('SIGTERM', () => {
				process.stdout.write('SIGTERM received', () => {
					process.stdout.end(() => process.exit(0));
				});
			});
		`);

            const before = Date.now();
            handler.stop();
            const result = await output;
            const delay = Date.now() - before;
            assert.strictEqual(result.trim(), 'stdin ended\nSIGTERM received');
            assert.ok(delay >= GRACE_TIME, `Expected at least ${GRACE_TIME}ms delay, got ${delay}ms`);
        });
    }

    test('sigkill after grace', async function () {
        this.timeout(GRACE_TIME * 10);

        const { child, handler, output } = run(`
			setInterval(() => {}, 1000);
			process.stdin.on('end', () => process.stdout.write('stdin ended\\n'));
			process.stdin.resume();
			process.on('SIGTERM', () => {
				process.stdout.write('SIGTERM received');
			});
			process.stdout.write('ready\\n');
		`);

        await Promise.race([once(child.stdout, 'data'), output]);
        const before = Date.now();
        handler.stop();
        const result = await output;
        const delay = Date.now() - before;
        if (!isWindows) {
            assert.strictEqual(result.trim(), 'ready\nstdin ended\nSIGTERM received');
        } else {
            assert.strictEqual(result.trim(), 'ready\nstdin ended');
        }
        assert.ok(delay >= GRACE_TIME * 2, `Expected at least ${GRACE_TIME * 2}ms delay, got ${delay}ms`);
    });
});
