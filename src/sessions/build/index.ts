/* SPDX-License-Identifier: MIT */

import { clean, compile, test } from '@vswork/build';

const component = 'sessions';
const [command = 'build', ...args] = process.argv.slice(2);

if (command === 'build') await compile(component);
else if (command === 'clean') await clean(component);
else if (command === 'assemble') await compile(component, { outDir: 'out' });
else if (command === 'test') await test(component, 'node', args);
else if (command === 'ci:electron') await test(component, 'electron', args);
else throw new Error(`Unknown ${component} command: ${command}`);
