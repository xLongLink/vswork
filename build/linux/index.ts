/* SPDX-License-Identifier: MIT */

import { $ } from 'bun';

import { prepareInstaller } from '../../src/desktop/build/package.ts';

const { arch, destination } = await prepareInstaller('linux');
await $`bash build/linux/deb.sh ${destination} ${arch === 'x64' ? 'amd64' : arch}`;
