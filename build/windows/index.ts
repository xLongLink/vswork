/* SPDX-License-Identifier: MIT */

import { copyFile } from 'node:fs/promises';

import { prepareInstaller } from '../../src/desktop/build/package.ts';
import { buildWin32Setup, installUpdater } from '../../src/desktop/build/windows.ts';

const { arch, destination } = await prepareInstaller('win32');
await installUpdater(arch, destination);
const installer = await buildWin32Setup(arch, 'user', destination);
await copyFile(installer, `dist/VSWork-win-${arch}.exe`);
