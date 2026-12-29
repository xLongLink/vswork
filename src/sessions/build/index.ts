/* SPDX-License-Identifier: MIT */

import { compile } from '@vswork/core/build/compile.ts';

await compile('sessions', process.argv[2] === 'assemble' ? { outDir: 'out' } : {});
