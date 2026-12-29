/* SPDX-License-Identifier: MIT */

import { clean, compile } from '@vswork/build';

const component = 'web';
const [command = 'build'] = process.argv.slice(2);

if (command === 'build') await compile(component);
else if (command === 'clean') await clean(component);
else if (command === 'assemble') await compile(component, { outDir: 'out' });
else throw new Error(`Unknown ${component} command: ${command}`);
