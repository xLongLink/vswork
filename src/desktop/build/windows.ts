import assert from 'assert';
import * as fs from 'fs';
import { createRequire } from 'module';
import * as path from 'path';

import { readFiles, removeOutput, writeFiles } from '@vswork/core/build/buildFiles.ts';
import { getVersion } from '@vswork/core/build/getVersion.ts';
import { streamToPromise } from '@vswork/core/build/streams.ts';

import pkg from '../../../package.json' with { type: 'json' };
import product from '../../../product.json' with { type: 'json' };
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { getVersionedResourcesFolder } from './electron.ts';
import { updateExecutableIcon } from './win32Resources.ts';

const repoPath = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(repoPath, 'src/desktop/package.json'));
const commit = getVersion(repoPath);
const buildPath = (arch: string) => path.join(path.dirname(repoPath), `VSCode-win32-${arch}`);
const setupDir = (arch: string, target: string) => path.join(repoPath, '.build', `win32-${arch}`, `${target}-setup`);
const innoSetupPath = path.join(path.dirname(path.dirname(require.resolve('innosetup'))), 'bin', 'ISCC.exe');
const packaging = path.join(repoPath, 'src/desktop/packaging/win32');
const signWin32Path = path.join(packaging, 'sign.ts');

async function packageInnoSetup(iss: string, definitions: Record<string, unknown>) {
    if (process.argv.some((arg) => arg === '--debug-inno')) {
        definitions.Debug = 'true';
    }

    if (process.argv.some((arg) => arg === '--sign')) {
        definitions.Sign = 'true';
    }

    const defs = Object.entries(definitions).map(([key, value]) => {
        assert(typeof value === 'string', `Missing value for '${key}' in Inno Setup package step`);
        return `/d${key}=${value}`;
    });
    const args = [iss, ...defs, `/sesrp=bun $q${signWin32Path}$q $f`];

    const code = await Bun.spawn([innoSetupPath, ...args], { stdio: ['ignore', 'inherit', 'inherit'] }).exited;
    if (code !== 0) {
        throw new Error(`InnoSetup returned exit code: ${code}`);
    }
}

export async function buildWin32Setup(arch: string, target: 'user' | 'system', sourcePath = buildPath(arch)) {
    const x64AppId = target === 'system' ? product.win32x64AppId : product.win32x64UserAppId;
    const arm64AppId = target === 'system' ? product.win32arm64AppId : product.win32arm64UserAppId;

    const outputPath = setupDir(arch, target);
    await removeOutput(outputPath);
    fs.mkdirSync(outputPath, { recursive: true });

    const quality = (product as typeof product & { quality?: string }).quality || 'dev';
    const versionedResourcesFolder = getVersionedResourcesFolder('win32', commit!);
    const productJsonRelativePath = path.join(versionedResourcesFolder, 'resources/app/product.json');
    const originalProductJsonPath = path.join(sourcePath, productJsonRelativePath);
    const productJsonPath = path.join(outputPath, 'product.json');
    const productJson = JSON.parse(fs.readFileSync(originalProductJsonPath, 'utf8')) as Record<string, unknown>;
    productJson.target = target;

    const definitions: Record<string, unknown> = {
        NameLong: product.nameLong,
        NameShort: product.nameShort,
        DirName: product.win32DirName,
        Version: pkg.version,
        RawVersion: pkg.version.replace(/-\w+$/, ''),
        Commit: commit,
        NameVersion: product.win32NameVersion + (target === 'user' ? ' (User)' : ''),
        ExeBasename: product.nameShort,
        RegValueName: product.win32RegValueName,
        ShellNameShort: product.win32ShellNameShort,
        AppMutex: product.win32MutexName,
        TunnelMutex: product.win32TunnelMutex,
        TunnelServiceMutex: product.win32TunnelServiceMutex,
        TunnelApplicationName: product.tunnelApplicationName,
        ApplicationName: product.applicationName,
        Arch: arch,
        AppId: { x64: x64AppId, arm64: arm64AppId }[arch],
        IncompatibleTargetAppId: { x64: product.win32x64AppId, arm64: product.win32arm64AppId }[arch],
        AppUserId: product.win32AppUserModelId,
        ArchitecturesAllowed: arch,
        ArchitecturesInstallIn64BitMode: arch,
        SourceDir: sourcePath,
        RepoDir: repoPath,
        OutputDir: outputPath,
        InstallTarget: target,
        ProductJsonRelativePath: productJsonRelativePath,
        ProductJsonPath: productJsonPath,
        VersionedResourcesFolder: versionedResourcesFolder,
        Quality: quality
    };

    if (quality === 'stable' || quality === 'insider') {
        definitions.AppxPackage = `${quality === 'stable' ? 'code' : 'code_insider'}_${arch}.appx`;
        definitions.AppxPackageDll = `${quality === 'stable' ? 'code' : 'code_insider'}_explorer_command_${arch}.dll`;
        definitions.AppxPackageName = `${product.win32AppUserModelId}`;
        const ctxMenu = (product as { win32ContextMenu?: Record<string, { clsid: string }> }).win32ContextMenu;
        if (ctxMenu && ctxMenu[arch]) {
            definitions.FileExplorerContextMenuCLSID = ctxMenu[arch].clsid;
        }
    }

    fs.writeFileSync(productJsonPath, JSON.stringify(productJson, undefined, '\t'));

    await packageInnoSetup(path.join(packaging, 'code.iss'), definitions);
    return path.join(outputPath, 'VSCodeSetup.exe');
}

export const windowsPackages = ['x64', 'arm64'].flatMap((arch) =>
    ['system-setup', 'user-setup', 'inno-updater'].map((kind) => `vscode-win32-${arch}-${kind}`)
);

export async function packageWindows(name: string) {
    if (!windowsPackages.includes(name)) throw new Error(`Unknown Windows target: ${name}`);
    const [, , arch, target] = name.split('-');
    if (target === 'user' || target === 'system') {
        return buildWin32Setup(arch, target);
    }
    await installUpdater(arch);
}

export async function installUpdater(arch: string, sourcePath = buildPath(arch)) {
    const tools = path.join(sourcePath, 'tools');
    await streamToPromise(
        readFiles('src/desktop/packaging/win32/{inno_updater.exe,vcruntime140.dll}', {
            base: 'src/desktop/packaging/win32'
        }).pipe(writeFiles(tools))
    );
    await updateExecutableIcon(
        path.join(tools, 'inno_updater.exe'),
        path.join(repoPath, 'src/desktop/resources/win32/code.ico')
    );
}
