/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

export function getMinimumNodeVersion(root: string): string {
	const range = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).engines?.node;
	if (typeof range !== 'string' || !/^\^\d+\.\d+\.\d+$/.test(range)) {
		throw new Error('package.json engines.node must specify a complete Node.js version prefixed with ^.');
	}
	return range.slice(1);
}

export function isSupportedNodeVersion(current: string, required: string): boolean {
	const [major, minor, patch] = current.split('.').map(Number);
	const [requiredMajor, requiredMinor, requiredPatch] = required.split('.').map(Number);
	return major === requiredMajor && (minor > requiredMinor || (minor === requiredMinor && patch >= requiredPatch));
}

export function getPinnedBunVersion(root: string): string {
	const { packageManager } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
	return /^bun@(\d+\.\d+\.\d+)$/.exec(packageManager)?.[1] ?? '';
}
