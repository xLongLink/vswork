/* SPDX-License-Identifier: MIT */

import { mkdtemp, rm, symlink } from 'node:fs/promises';

import { $ } from 'bun';

import { prepareInstaller } from '../../src/desktop/build/package.ts';

const { arch, destination } = await prepareInstaller('darwin');
const image = `dist/VSWork-mac-${arch}.dmg`;
const staging = await mkdtemp('.build/dmg-');
try {
    await $`ditto ${destination}/VSWork.app ${staging}/VSWork.app`;
    await $`codesign --force --deep --sign - ${staging}/VSWork.app`;
    await symlink('/Applications', `${staging}/Applications`);
    await $`hdiutil create -ov -volname VSWork -srcfolder ${staging} ${image}`;
    await $`hdiutil verify ${image}`;
} finally {
    await rm(staging, { recursive: true, force: true });
}
