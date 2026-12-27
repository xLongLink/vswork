/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

export async function bundlePreviewScript(entry: string): Promise<string> {
	const result = await Bun.build({
		entrypoints: [path.join(import.meta.dirname, '..', 'preview-src', entry)],
		target: 'browser',
		format: 'iife',
	});
	return result.outputs[0].text();
}
