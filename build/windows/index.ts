/* SPDX-License-Identifier: MIT */

import { copyFile } from 'node:fs/promises';

import { prepareInstaller } from '../shared/desktop.ts';
import { buildWin32Setup, installUpdater } from './setup.ts';

const { arch, destination } = await prepareInstaller('win32');
await installUpdater(arch, destination);
const installer = await buildWin32Setup(arch, 'user', destination);
await copyFile(installer, `dist/VSWork-win-${arch}.exe`);
