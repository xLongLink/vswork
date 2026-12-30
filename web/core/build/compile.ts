/* SPDX-License-Identifier: MIT */

import path from 'node:path';

import { copyCodicons } from './codicons.ts';
import { buildComponents } from './components.ts';
import { clientOutput, currentComponent } from './layout.ts';

const component = currentComponent();
const assemble = component === 'workbench' && process.argv[2] === 'assemble';
copyCodicons(path.resolve(import.meta.dirname, '../..'));
await buildComponents(component, assemble ? clientOutput : undefined);
