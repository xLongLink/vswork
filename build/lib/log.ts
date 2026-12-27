/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import ansiColors from 'ansi-colors';

const color = !process.argv.includes('--no-color') && (process.argv.includes('--color') || Bun.enableANSIColors);

function timestamp() {
	const time = new Date().toTimeString().slice(0, 8);
	return `[${color ? ansiColors.gray(time) : time}]`;
}

export default function log(...args: unknown[]) {
	console.log(timestamp(), ...args);
}

log.warn = (...args: unknown[]) => console.warn(timestamp(), ...args);
