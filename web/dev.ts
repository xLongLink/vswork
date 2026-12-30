import { resolve, sep } from 'node:path';

import { build } from './build';

export function serve(port: number) {
    const root = resolve(import.meta.dir, 'dist');
    return Bun.serve({
        hostname: '127.0.0.1',
        port,
        async fetch(request) {
            let path: string;
            try {
                path = decodeURIComponent(new URL(request.url).pathname);
            } catch {
                return new Response(null, { status: 400 });
            }
            const file = resolve(root, path === '/' ? 'index.html' : '.' + path);
            if (file.startsWith(root + sep) && (await Bun.file(file).exists())) {
                return new Response(Bun.file(file));
            }
            return new Response(null, { status: 404 });
        }
    });
}

if (import.meta.main) {
    await build();
    console.log(`VSWork ${serve(5173).url}`);
}
