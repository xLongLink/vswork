import { cp, mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { $ } from 'bun';

import { engines } from './artcraft/build/manifest';

export async function build() {
    const runtime = resolve(Bun.env.VSWORK_RUNTIME ?? '../dist/workspace-runtime');
    const engine = join(runtime, 'out');
    if (!(await Bun.file(join(engine, 'vs/workbench/workbench.web.main.internal.js')).exists())) {
        throw new Error('Build the browser runtime first or set VSWORK_RUNTIME. See web/README.md.');
    }
    await rm('dist', { force: true, recursive: true });
    await mkdir('dist');
    const result = await Bun.build({ entrypoints: ['src/index.html'], outdir: 'dist', target: 'browser' });
    if (!result.success) {
        throw new AggregateError(result.logs);
    }
    const options = {
        recursive: true,
        filter: (path: string) =>
            !path.endsWith('.map') &&
            !path.endsWith('extensionHostWorkerMain.js') &&
            !path.endsWith('webWorkerExtensionHostIframe.html')
    };
    await cp(engine, 'dist/out', options);
    const installed = await Promise.all(
        Object.keys(engines).map((id) => Bun.file(`dist/out/vs/artcraft/${id}/${id}_bg.wasm`).exists())
    );
    if (!installed.every(Boolean)) {
        await $`bash artcraft/build/install.sh dist`;
    }
    await cp(join(runtime, 'node_modules'), 'dist/node_modules', options);
    await cp(join(runtime, 'LICENSE'), 'dist/LICENSE');
}

if (import.meta.main) {
    await build();
}
