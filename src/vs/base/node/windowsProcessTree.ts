/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IProcessTreeNode } from '@vscode/windows-process-tree';

export async function getWindowsProcessTree(pid: number, options?: { includeCommandLine: boolean }): Promise<IProcessTreeNode | undefined> {
	const { getProcessTree, ProcessDataFlag } = await import('@vscode/windows-process-tree');
	return new Promise(resolve => {
		getProcessTree(pid, resolve, options?.includeCommandLine ? ProcessDataFlag.CommandLine : ProcessDataFlag.None);
	});
}
