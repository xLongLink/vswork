/* SPDX-License-Identifier: MIT */

import http from 'node:http';
import { createRequire } from 'node:module';

const { createServer }: {
	createServer(options: { rootDir: string }): Promise<{ handle: http.RequestListener }>;
} = createRequire(import.meta.url)('yaserver');

export async function serve(rootDir: string, port: number): Promise<http.Server> {
	const files = await createServer({ rootDir });
	const server = http.createServer((request, response) => files.handle(request, response));
	return new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, '127.0.0.1', () => resolve(server));
	});
}
