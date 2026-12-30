import { resolve } from 'node:path';

import { serve } from '../dev';

const paths = process.argv.slice(2).map((path) => resolve(path));
if (!paths.length) {
    throw new Error('Pass at least one project folder.');
}
const api = resolve(Bun.env.VSWORK_API ?? '../api/dist/server.js');
const electron = Bun.env.ELECTRON ?? resolve('../.build/electron/work');
if (!(await Bun.file('dist/index.html').exists()) || !(await Bun.file(api).exists())) {
    throw new Error('Build web and api before launching the desktop client.');
}
const web = serve(0);
try {
    const desktop = Bun.spawn([electron, resolve(import.meta.dir, 'main.cjs')], {
        env: {
            ...Bun.env,
            VSWORK_WEB: web.url.origin,
            VSWORK_API: api,
            VSWORK_BUN: process.execPath,
            VSWORK_PATHS: JSON.stringify(paths)
        },
        stdout: 'inherit',
        stderr: 'inherit'
    });
    process.on('SIGINT', () => desktop.kill());
    process.on('SIGTERM', () => desktop.kill());
    process.exitCode = await desktop.exited;
} finally {
    void web.stop(true);
}
