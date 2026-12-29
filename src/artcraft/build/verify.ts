/* SPDX-License-Identifier: MIT */

import { mkdir, mkdtempDisposable } from 'node:fs/promises';

import { $ } from 'bun';

import { appIds } from '../../workbench/src/contrib/artcraft/browser/registry.ts';

const root = `${import.meta.dirname}/../../..`;
await mkdir(`${root}/.build`, { recursive: true });
await using target = await mkdtempDisposable(`${root}/.build/artcraft-`);
await mkdir(`${target.path}/out/vs`, { recursive: true });
await $`bash src/artcraft/build/install.sh ${target.path}`.cwd(root);
for (const id of appIds) {
    const base = `${target.path}/out/vs/artcraft/${id}/${id}`;
    const bindings: unknown = await import(`${base}.js`);
    const wasm = await Bun.file(`${base}_bg.wasm`).arrayBuffer();
    if (
        !bindings ||
        typeof bindings !== 'object' ||
        !('default' in bindings) ||
        typeof bindings.default !== 'function' ||
        !WebAssembly.validate(wasm)
    ) {
        throw new Error(`Invalid ArtCraft engine: ${id}`);
    }
}
