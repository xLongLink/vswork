import { parseArgs } from 'node:util';

import { $ } from 'bun';

const { values } = parseArgs({
    options: {
        reuse: { type: 'boolean' },
        tag: { type: 'string', default: 'vswork:latest' },
        'cache-from': { type: 'string' },
        pull: { type: 'boolean' }
    }
});

if (process.arch !== 'x64' && process.arch !== 'arm64') {
    throw new Error(`Unsupported server architecture: ${process.arch}`);
}
const arch = process.arch === 'x64' ? 'amd64' : 'arm64';
if (!values.reuse) {
    await $`bun run build:server:web`;
}

const archive = `dist/VSWork-server-linux-${arch}.tar.gz`;
if (!Bun.file(archive).size) {
    throw new Error(`Missing or empty ${archive}. Run bun run build:server:web first.`);
}

const options = values.pull ? ['--pull'] : [];
if (values['cache-from']) {
    options.push('--cache-from', values['cache-from'], '--build-arg', 'BUILDKIT_INLINE_CACHE=1');
}
await $`docker build --platform linux/${arch} ${options} -f build/docker/server.Dockerfile -t ${values.tag} dist`;
