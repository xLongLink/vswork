/* SPDX-License-Identifier: MIT */

import { execFileSync } from 'node:child_process';
import { relative } from 'node:path';

const [base, report] = process.argv.slice(2);
const diff = execFileSync(
    'git',
    [
        '-c',
        'core.quotePath=false',
        'diff',
        '--no-color',
        '--unified=0',
        base,
        '--',
        '*.ts',
        '*.mts',
        '*.cts',
        '*.tsx',
        '*.js',
        '*.jsx',
        '*.mjs',
        '*.cjs'
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
);

const additions = new Map<string, [number, number][]>();
let ranges: [number, number][] = [];
for (const line of diff.split('\n')) {
    if (line.startsWith('+++ b/')) {
        ranges = [];
        additions.set(line.slice(6), ranges);
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk) {
        const start = Number(hunk[1]);
        ranges.push([start, start + Number(hunk[2] ?? 1)]);
    }
}

// Bun's Unix report starts each diagnostic with an absolute path, line and column.
const diagnostics = await Bun.file(report).text();
for (const [message, file, line] of diagnostics.matchAll(/^(.+?):(\d+):\d+: .*$/gm)) {
    const number = Number(line);
    if (additions.get(relative(process.cwd(), file))?.some(([start, end]) => start <= number && number < end)) {
        console.error(message);
        process.exitCode = 1;
    }
}
