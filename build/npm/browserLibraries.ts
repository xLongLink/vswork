/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Unbundled workbench windows and workers resolve relative ESM imports only.
export const browserLibraries = [
	'src/vs/base/browser/dompurify/dompurify',
	'src/vs/base/common/yaml-parser',
	'src/vs/base/common/marked/marked',
	'src/vs/base/common/semver/semver',
	'src/vs/base/common/jsonc-parser',
];

if (import.meta.main) {
	const root = path.resolve(import.meta.dirname, '../..');
	for (const entry of browserLibraries) {
		await build({
			absWorkingDir: root,
			stdin: { contents: await readFile(path.join(root, `${entry}.d.ts`), 'utf8'), resolveDir: root, loader: 'ts' },
			outfile: `${entry}.js`,
			bundle: true,
			format: 'esm',
			target: 'es2024',
		});
	}
}
