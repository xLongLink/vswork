/* SPDX-License-Identifier: MIT */

import { compile } from '@vswork/core/build/compile.ts';
import { clientOutput } from '@vswork/core/build/layout.ts';

await compile('sessions', process.argv[2] === 'assemble' ? { outDir: clientOutput } : {});
