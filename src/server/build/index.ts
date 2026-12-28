/* SPDX-License-Identifier: MIT */

import { bundle, runProject } from '@vswork/build';

await runProject(import.meta.dirname, {
    bundle: (args) => bundle('server', args),
    'bundle:web': (args) => bundle('server-web', args)
});
