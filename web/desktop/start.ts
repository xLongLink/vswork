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
const secret = crypto.randomUUID();
const backend = Bun.spawn([process.execPath, api, ...paths], {
    env: {
        ...Bun.env,
        VSWORK_TOKEN: secret,
        WEB_ORIGIN: web.url.origin,
        PORT: '0',
        LIFECYCLE: 'managed',
        VSWORK_TERMINAL: '1'
    },
    stdout: 'pipe'
});
let desktop: Bun.Subprocess | undefined;
function stop() {
    desktop?.kill();
    backend.kill();
    void web.stop(true);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
try {
    const { value } = await backend.stdout.getReader().read();
    const address = new TextDecoder().decode(value).match(/^VSWork API (http:\/\/127\.0\.0\.1:\d+)\//)?.[1];
    if (!address) {
        throw new Error('The managed API failed to start.');
    }
    desktop = Bun.spawn([electron, resolve(import.meta.dir, 'main.cjs')], {
        env: { ...Bun.env, VSWORK_WEB: web.url.origin, VSWORK_ADDRESS: address, VSWORK_SECRET: secret },
        stdout: 'inherit',
        stderr: 'inherit'
    });
    process.exitCode = await desktop.exited;
} finally {
    stop();
}
