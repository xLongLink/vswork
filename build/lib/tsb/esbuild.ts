/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import esbuild from 'esbuild';
import ts from 'typescript';

export function createTransform(options: ts.CompilerOptions, extension: boolean) {
	const target = options.target === undefined ? undefined : ts.ScriptTarget[options.target];
	const tsconfigRaw = JSON.stringify({ compilerOptions: options });
	const nodeModules = options.module === ts.ModuleKind.Node16 || options.module === ts.ModuleKind.NodeNext;

	function formatFor(file: string): 'cjs' | 'esm' {
		if (!extension || file.endsWith('.mts')) {
			return 'esm';
		}
		if (file.endsWith('.cts')) {
			return 'cjs';
		}
		if (nodeModules) {
			return ts.getImpliedNodeFormatForFile(file, undefined, ts.sys, options) === ts.ModuleKind.CommonJS ? 'cjs' : 'esm';
		}
		return (options.module ?? ts.ModuleKind.CommonJS) === ts.ModuleKind.CommonJS ? 'cjs' : 'esm';
	}

	return (sourcefile: string, contents: Buffer) => {
		const format = formatFor(sourcefile);
		return esbuild.transform(contents, {
			sourcefile, format, target, tsconfigRaw,
			platform: extension ? 'node' : undefined,
			loader: 'ts',
			sourcemap: 'inline',
			supported: {
				'class-static-blocks': false,
				'class-field': !extension,
				'dynamic-import': format !== 'cjs' || nodeModules
			}
		});
	};
}
