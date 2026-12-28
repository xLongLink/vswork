/* SPDX-License-Identifier: MIT */

import { bundle, runProject } from '@vswork/build';

await runProject(import.meta.dirname, {
    bundle: (args) => bundle('desktop', args),
    package: async ([target = 'vscode-min']) =>
        (await import('../../../build/shared/desktop.ts')).packageDesktop(target)
});
