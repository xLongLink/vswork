/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function createPackageMatcher(patterns: readonly string[], { dot = false } = {}) {
	const globs = patterns.map(pattern => new Bun.Glob(pattern));
	// Bun.Glob.match includes hidden path segments even for ordinary wildcards.
	return (file: string) => (dot || !/(^|\/)\./.test(file)) && globs.some(glob => glob.match(file));
}
