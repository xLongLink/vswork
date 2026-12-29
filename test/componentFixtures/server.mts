/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';
import { parseArgs } from 'node:util';

import { copyCodicons } from '../../build/lib/prepareClient.ts';

const root = path.resolve(import.meta.dirname, '../..');
const {
    values: { mermaid, port }
} = parseArgs({ options: { mermaid: { type: 'boolean' }, port: { type: 'string' } } });
copyCodicons(root);
const directory = mermaid ? 'src/extensions/mermaid-markdown-features/preview-src' : 'src/{workbench,sessions}/tests';
const files = Array.from(new Bun.Glob(`${directory}/**/*.fixture.ts`).scanSync(root), (file) =>
    JSON.stringify(`./${file.replaceAll('\\', '/')}`)
).sort();
const imports = files.map((file, i) => `import * as f${i} from ${file};`);
const fixtures = files.map((file, i) => `${file}: f${i}`);
const bundle = await Bun.build({
    root,
    entrypoints: [path.join(root, 'fixtures.js')],
    files: {
        [path.join(root, 'src/sessions/workbench/browser/media/code-icon.svg')]: await Bun.file(
            path.join(root, 'src/workbench/src/browser/media/code-icon.svg')
        ).text(),
        [path.join(root, 'fixtures.js')]: `
			import { ExplorerApp } from '@vscode/component-explorer/viewer';
			${imports.join('\n')}
			new ExplorerApp(document.getElementById('root'), { loadFixtures: async () => ({${fixtures.join(',')}}) });
		`
    },
    target: 'browser',
    loader: { '.ttf': 'file', '.svg': 'file' },
    plugins: [
        {
            name: 'fixture-themes',
            setup(build) {
                build.onLoad({ filter: /\/extensions\/theme-[^/]+\/themes\/.*\.json$/ }, async ({ path }) => ({
                    contents: await Bun.file(path).text(),
                    loader: 'text'
                }));
            }
        }
    ]
});

const assets = new Map<string, Blob>();
for (const file of bundle.outputs) {
    const name = file.path.slice(1);
    if (name.endsWith('.css')) {
        const css = (await file.text()).replace(/^\/\* (?:\.\.\/)*(src\/.*?\.css) \*\/$/gm, '/* @css-source: $1 */');
        assets.set(name, new Blob([css], { type: 'text/css' }));
    } else {
        assets.set(name, file);
    }
}
const wasm = 'node_modules/vscode-oniguruma/release/onig.wasm';
assets.set(`/${wasm}`, Bun.file(path.join(root, wasm)));
const media = 'src/workbench/tests/browser/componentFixtures/chat/media';
for (const name of new Bun.Glob('*.png').scanSync(path.join(root, media))) {
    assets.set(`/${media}/${name}`, Bun.file(path.join(root, media, name)));
}
for (const file of new Bun.Glob('extensions/*/{fileicons,icons,syntaxes}/**/*').scanSync(path.join(root, 'src'))) {
    const resource = Bun.file(path.join(root, 'src', file));
    const url = encodeURI(`/${file.replaceAll('\\', '/')}`);
    assets.set(url, resource);
    assets.set(`/src${url}`, resource);
}
const html = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/fixtures.css">
	<style>html,body,#root{height:100%;width:100%;margin:0;padding:0}</style>
	<div id="root"></div><script type="module" src="/fixtures.js"></script>`;
const server = Bun.serve({
    hostname: '127.0.0.1',
    port: Number(port ?? 0),
    fetch(request) {
        const { pathname } = new URL(request.url);
        if (pathname === '/___explorer' || pathname === '/___explorer.html') {
            return new Response(html, { headers: { 'Content-Type': 'text/html' } });
        }
        const asset = assets.get(pathname);
        return asset ? new Response(asset) : new Response(null, { status: 404 });
    }
});
console.log(`http://localhost:${server.port}/`);
