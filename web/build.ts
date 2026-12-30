import { copyFile, mkdir, rm } from 'node:fs/promises';

import { $ } from 'bun';

import { copyRuntime } from './build/runtime';
import { buildBrowserLibraries } from './core/build/browserLibraries';
import { copyCodicons } from './core/build/codicons';
import { bundleToOutput } from './workbench/build/bundle';

export async function build() {
    await rm('dist', { recursive: true, force: true });
    await mkdir('dist');
    copyCodicons();
    await buildBrowserLibraries();
    await bundleToOutput('dist/out');
    await Promise.all([
        copyRuntime('dist'),
        copyFile('LICENSE', 'dist/LICENSE'),
        $`bash artcraft/build/install.sh dist`,
        Bun.build({ entrypoints: ['src/index.html'], outdir: 'dist', target: 'browser' })
    ]);
}

if (import.meta.main) {
    await build();
}
