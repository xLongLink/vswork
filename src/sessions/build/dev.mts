/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';
import { parseArgs } from 'node:util';

import { clientOutput } from '@vswork/core/build/layout.ts';
import open from 'open';

const APP_ROOT = path.resolve(import.meta.dirname, '../../..');

async function main() {
    const { values: args } = parseArgs({
        options: {
            help: { type: 'boolean' },
            'no-open': { type: 'boolean' },
            'skip-welcome': { type: 'boolean' },
            mock: { type: 'boolean' },
            mobile: { type: 'boolean' },
            host: { type: 'string' },
            port: { type: 'string' }
        }
    });

    if (args.help) {
        console.log(
            'bun run sessions:web [options]\n' +
                '  --host <host>   Host to bind to (default: localhost)\n' +
                '  --port <port>   Port to bind to (default: 8081)\n' +
                '  --no-open       Do not open browser automatically\n' +
                '  --skip-welcome  Skip the sessions welcome overlay\n' +
                '  --mock          Load mock extension for E2E testing\n' +
                '  --mobile        Serve the mobile (phone) workbench entry point\n'
        );
        return;
    }

    const HOST = args.host ?? 'localhost';
    if (!args.mobile && !args.mock) {
        throw new Error('Use --mobile for the phone build or --mock for the session test fixture.');
    }
    const PORT = parseInt(args.port ?? '8081', 10);

    const css = new Bun.Glob('**/*.css');
    const server = Bun.serve({
        hostname: HOST,
        port: PORT,
        development: false,
        async fetch(request, server) {
            const { pathname } = new URL(request.url);
            if (pathname === '/' || pathname === '/index.html') {
                const styles = [...css.scanSync(path.join(APP_ROOT, clientOutput))].map((file) =>
                    file.replaceAll('\\', '/')
                );
                return new Response(getSessionsHTML(HOST, server.port!, styles, !!args.mock, !!args.mobile), {
                    headers: { 'Content-Type': 'text/html; charset=utf-8' }
                });
            }
            const file = Bun.file(path.join(APP_ROOT, pathname));
            if (!(await file.exists())) {
                return new Response('Not found', { status: 404 });
            }
            return new Response(file, { headers: { 'Access-Control-Allow-Origin': '*' } });
        }
    });
    console.log(`\n  Sessions Web${args.mobile ? ' (mobile)' : ''} running at: ${server.url}\n`);
    if (!args['no-open']) {
        await open(`${server.url}${args['skip-welcome'] ? '?skip-sessions-welcome' : ''}`);
    }
}

function getSessionsHTML(host: string, port: number, cssModules: string[], useMock: boolean, useMobile: boolean) {
    const baseUrl = `http://${host}:${port}`;
    const fileRoot = `${baseUrl}/${clientOutput}`;

    // Build the import map server-side. Each CSS file gets mapped to a
    // data: URI containing a JS module that injects the stylesheet via
    // a global helper function. This must be a static <script type="importmap">
    // declared before any <script type="module"> tags.
    const imports: Record<string, string> = {};
    for (const cssModule of cssModules) {
        const cssUrl = `${fileRoot}/${cssModule}`;
        const jsSrc = `globalThis._VSCODE_CSS_LOAD('${cssUrl}');\n`;
        const encoded = Buffer.from(jsSrc).toString('base64');
        imports[cssUrl] = `data:application/javascript;base64,${encoded}`;
    }
    const importMapJson = JSON.stringify({ imports }, null, 2);

    // When --mock is passed, load the E2E mock extension
    const additionalBuiltinExtensions = useMock
        ? `additionalBuiltinExtensions: [{ scheme: 'http', authority: '${host}:${port}', path: '/src/sessions/tests/e2e/extensions/sessions-e2e-mock' }],`
        : '';

    // The mobile entry point is a separate, allow-listed bundle with its own
    // workbench. The mock variant swaps in the same mock services as desktop.
    const entryModule = useMobile
        ? useMock
            ? 'test/agents.web.mobile.test.internal'
            : 'agents.web.mobile.main.internal'
        : 'test/sessions.web.test.internal';

    // Expose safe-area insets without disabling browser zoom.
    const viewportMeta = useMobile
        ? `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />`
        : `<meta name="viewport" content="width=device-width, initial-scale=1" />`;

    return `<!DOCTYPE html>
<html>
<head>
	<meta charset="utf-8" />
	${viewportMeta}
	<title>${useMobile ? 'Agents' : 'Sessions'}</title>
	<style id="vscode-css-modules"></style>
	<script>
		globalThis._VSCODE_FILE_ROOT = '${fileRoot}';
		const sheet = document.getElementById('vscode-css-modules').sheet;
		// Append so the cascade follows load order (later stylesheet wins), matching
		// the bundled build and the Electron dev loader. The default index prepends
		// and inverts precedence, which makes dev styling diverge from production.
		globalThis._VSCODE_CSS_LOAD = function (url) { sheet.insertRule(\`@import url(\${url});\`, sheet.cssRules.length); };
	</script>
	<script type="importmap">
${importMapJson}
	</script>
</head>
<body aria-label="">
	<script type="module">
		import { create, URI } from '${fileRoot}/vs/sessions/${entryModule}.js';
		create(document.body, {
			productConfiguration: {
				nameShort: '${useMobile ? 'Agents' : 'Sessions (Web)'}',
				nameLong: '${useMobile ? 'Agents' : 'Sessions (Web)'}',
				enableTelemetry: false,
			},
			${additionalBuiltinExtensions}
			workspaceProvider: {
				workspace: ${useMock ? `{ folderUri: URI.parse('mock-fs://mock-repo/mock-repo') }` : 'undefined'},
				open: async () => false,
				payload: [['isSessionsWindow', 'true']],
			},
		});
	</script>
</body>
</html>`;
}

await main();
