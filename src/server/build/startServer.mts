/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';

export function parseServerArgs(flag: 'launch' | 'playground') {
    const argv = process.argv.slice(2);
    const { values, tokens } = parseArgs({
        args: argv,
        strict: false,
        allowNegative: true,
        tokens: true,
        options: {
            help: { type: 'boolean' },
            [flag]: { type: 'boolean' },
            verbose: { type: 'boolean' },
            host: { type: 'string' },
            port: { type: 'string' },
            browser: { type: 'string' },
            browserType: { type: 'string' }
        }
    });
    const local = new Set<number>();
    let enabled = false;
    for (const token of tokens) {
        if (token.kind === 'option' && token.name === flag) {
            local.add(token.index);
            const next = argv[token.index + 1];
            const separate = argv[token.index] === `--${flag}` && (next === 'true' || next === 'false');
            enabled = token.rawName === `--${flag}` && (separate ? next : token.value) !== 'false';
            if (separate) {
                local.add(token.index + 1);
            }
        }
    }
    return { values, forwarded: argv.filter((_, index) => !local.has(index)), enabled };
}

export function startServer(entryPoint: string, args: string[], onAddress?: (address: string) => void) {
    const child = spawn(process.execPath, [entryPoint, ...args], {
        stdio: ['inherit', onAddress ? 'pipe' : 'inherit', 'inherit']
    });
    if (onAddress && child.stdout) {
        child.stdout.pipe(process.stdout);
        const lines = createInterface({ input: child.stdout });
        lines.on('line', (line) => {
            const match = /Web UI available at (.*)/.exec(line);
            if (match) {
                lines.close();
                child.stdout?.resume();
                onAddress(match[1]);
            }
        });
    }

    child.on('exit', (code) => process.exit(code ?? 1));
    process.on('exit', () => child.kill());
    process.on('SIGINT', () => process.exit(130));
    process.on('SIGTERM', () => process.exit(143));
}
