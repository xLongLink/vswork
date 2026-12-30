/* SPDX-License-Identifier: MIT */

import { rm } from 'node:fs/promises';

import { currentComponent } from './layout.ts';

const component = currentComponent();
await Promise.all([
    rm('dist', { recursive: true, force: true }),
    rm(`../.build/components/${component}.sha`, { force: true })
]);
