/* SPDX-License-Identifier: MIT */

export async function listExtensionFiles(cwd: string) {
    const vsce = await import('@vscode/vsce');
    return vsce.listFiles({ cwd, packageManager: vsce.PackageManager.None });
}
