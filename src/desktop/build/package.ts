/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as fs from 'fs';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import * as path from 'path';

import { readFiles, removeOutput, writeFiles } from '@vswork/core/build/buildFiles.ts';
import { copyCodicons } from '@vswork/core/build/codicons.ts';
import { readISODate, writeISODate } from '@vswork/core/build/date.ts';
import { getProductionDependencies, toPackagedLayout } from '@vswork/core/build/dependencies.ts';
import {
    filter,
    readManifest,
    rename,
    replace,
    setExecutableBit,
    updateDependencySourceMaps
} from '@vswork/core/build/fileTransforms.ts';
import { getVersion } from '@vswork/core/build/getVersion.ts';
import { productOutput } from '@vswork/core/build/layout.ts';
import * as i18n from '@vswork/core/build/nls/i18n.ts';
import { computeNLSMetadataHash } from '@vswork/core/build/nls/nlsMetadata.ts';
import { nodeModuleGlobs } from '@vswork/core/build/nodeModules.ts';
import { merge, streamToPromise } from '@vswork/core/build/streams.ts';
import { inlineMeta } from '@vswork/workbench/build/inlineMeta.ts';
import { getRipgrepExcludeFilter } from '@vswork/workbench/build/ripgrep.ts';
import { runBundle } from '@vswork/workbench/build/runBundle.ts';
import { bundleDirectory, getBootstrapEntryPointsForTarget } from '@vswork/workbench/build/targets.ts';
import { $ } from 'bun';
import {
    packageDesktopExtensions,
    packageNativeExtensions,
    prepareExtensions
} from 'vscode-extensions/build/package.mts';

import packageJson from '../../../package.json' with { type: 'json' };
import product from '../../../product.json' with { type: 'json' };
import { createAsar } from './asar.ts';
import { readDictationRuntimeResults } from './dictation-runtime/common.ts';
import { getVersionedResourcesFolder, prepareElectron } from './electron.ts';
import { getElectronVersion } from './electronVersion.ts';
import { generateNodeCompileCache, shouldGenerateNodeCompileCache } from './nodeCompileCache.ts';
import {
    ensureOSProxyResolverPlatformPackage,
    getOSProxyResolverExcludeFilter,
    getOSProxyResolverPlatformFiles
} from './osProxyResolver.ts';
import { patchWin32Dependencies } from './win32Resources.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const commit = getVersion(root);
const sourceMappingURLBase = `https://main.vscode-cdn.net/sourcemaps/${commit}`;
const isCI =
    !!process.env['CI'] || !!process.env['BUILD_ARTIFACTSTAGINGDIRECTORY'] || !!process.env['GITHUB_WORKSPACE'];

/**
 * Compute checksums for some files.
 *
 * @param out The out folder to read the file from.
 * @param filenames The paths to compute a checksum for.
 * @return A map of paths to checksums.
 */
function computeChecksums(out: string, filenames: string[]): Record<string, string> {
    const result: Record<string, string> = {};
    filenames.forEach(function (filename) {
        const fullPath = path.join(process.cwd(), out, filename);
        result[filename] = computeChecksum(fullPath);
    });
    return result;
}

/**
 * Compute checksums for a file.
 *
 * @param filename The absolute path to a filename.
 * @return The checksum for `filename`.
 */
function computeChecksum(filename: string): string {
    const contents = fs.readFileSync(filename);

    const hash = crypto.createHash('sha256').update(contents).digest('base64').replace(/=+$/, '');

    return hash;
}

// foundry-local-sdk (on-device chat dictation) loads its N-API addons and shared
// libraries from the per-user runtime cache. Exclude the package's native files,
// which may require a newer glibc than VS Code's supported maximum.
function getFoundryLocalExcludeFilter(): string[] {
    return ['**', '!**/foundry-local-sdk/prebuilds/**'];
}

async function packageApp(platform: string, arch: string, out: string, destination: string) {
    const versionedResourcesFolder = getVersionedResourcesFolder(platform, commit!);
    const quality = (product as { quality?: string }).quality;
    const version = quality && quality !== 'stable' ? `${packageJson.version}-${quality}` : packageJson.version;
    await ensureOSProxyResolverPlatformPackage(platform, arch);
    const app = await prepareElectron(destination, platform, arch, version);

    const checksums = computeChecksums(out, [
        'vs/base/parts/sandbox/electron-browser/preload.js',
        'vs/workbench/workbench.desktop.main.js',
        'vs/workbench/workbench.desktop.main.css',
        'vs/workbench/api/node/extensionHostProcess.js',
        'vs/code/electron-browser/workbench/workbench.html',
        'vs/code/electron-browser/workbench/workbench.js'
    ]);

    const src = readFiles(out + '/**', { base: '.' })
        .pipe(
            rename(function (file) {
                file.dirname = path.join('out', path.relative(out, file.dirname));
            })
        )
        .pipe(setExecutableBit(['**/*.sh']));

    const platformSpecificBuiltInExtensionsExclusions = product.builtInExtensions
        .filter((ext) => {
            if (!(ext as { platforms?: string[] }).platforms) {
                return false;
            }

            const set = new Set((ext as { platforms?: string[] }).platforms);
            return !set.has(platform);
        })
        .map((ext) => `!.build/extensions/${ext.name}/**`);

    const extensions = readFiles(['.build/extensions/**', ...platformSpecificBuiltInExtensionsExclusions], {
        base: '.build',
        dot: true
    });

    const sourceFilterPattern = isCI ? ['**', '!**/*.{js,css}.map'] : ['**'];
    const sources = merge(src, extensions).pipe(filter(sourceFilterPattern, { dot: true }));

    const name = product.nameShort;
    const packageJsonUpdates: Record<string, unknown> = { name, version, main: './out/main.js' };

    if (platform === 'linux') {
        packageJsonUpdates.desktopName = `${product.applicationName}.desktop`;
    }

    const manifest = readManifest('package.json', packageJsonUpdates);
    const dictationRuntime = readDictationRuntimeResults();
    const productFile = readManifest('product.json', {
        commit,
        nlsMetadataHash: computeNLSMetadataHash(path.join(root, out), commit),
        date: readISODate(out),
        checksums,
        version,
        ...(dictationRuntime && { dictationRuntime })
    });

    const license = readFiles(product.licenseFileName, { base: '.' });

    // TODO the API should be copied to `out` during compile, not here
    const api = readFiles('src/vscode-dts/vscode.d.ts').pipe(rename('out/vscode-dts/vscode.d.ts'));

    const telemetry = readFiles('.build/telemetry/**', { base: '.build/telemetry', dot: true });

    const productionDependencies = getProductionDependencies(root);
    const dependenciesSrc = productionDependencies
        .map((d) => path.relative(root, d.source))
        .map((d) => [`${d}/**`, `!${d}/**/{test,tests}/**`])
        .flat()
        .concat('!**/*.mk');

    const depFilterPattern = [
        '**',
        `!**/${getElectronVersion()}/**`,
        '!**/bin/darwin-arm64-87/**',
        '!**/package-lock.json',
        '!**/yarn.lock'
    ];
    if (isCI) {
        depFilterPattern.push('!**/*.{js,css}.map');
    }

    const cleanedDeps = readFiles(dependenciesSrc, { base: '.', dot: true })
        .pipe(toPackagedLayout(productionDependencies))
        .pipe(filter(depFilterPattern))
        .pipe(filter(nodeModuleGlobs()));
    const osProxyResolverPlatformPackage = readFiles(getOSProxyResolverPlatformFiles(platform, arch), {
        base: '.',
        dot: true,
        allowEmpty: true
    });

    const deps = merge(cleanedDeps, osProxyResolverPlatformPackage)
        .pipe(filter(getRipgrepExcludeFilter(platform, arch), { dot: true }))
        .pipe(filter(getFoundryLocalExcludeFilter(), { dot: true }))
        .pipe(filter(getOSProxyResolverExcludeFilter(platform, arch), { dot: true }))
        .pipe(updateDependencySourceMaps(sourceMappingURLBase))
        .pipe(
            createAsar(
                path.join(process.cwd(), 'node_modules'),
                [
                    '**/*.node',
                    '**/@vscode/ripgrep-universal/bin/**',
                    '**/node-pty/build/Release/*',
                    '**/node-pty/build/Release/conpty/*',
                    '**/node-pty/lib/worker/conoutSocketWorker.js',
                    '**/node-pty/lib/shared/conout.js',
                    // node-pty spawns `conoutSocketWorker.js` as a Worker from the unpacked
                    // tree (Windows only). Unpack node-pty's `package.json` alongside it so
                    // Node finds a `package.json` without `"type": "module"` when walking up
                    // from the worker file. Otherwise the lookup reaches the app's own
                    // `package.json` (`"type": "module"`), the CommonJS worker is loaded as
                    // ESM and throws `exports is not defined`, the worker never signals ready,
                    // and node-pty blocks the pty host on `ConnectNamedPipe`.
                    '**/node-pty/package.json',
                    '**/*.wasm',
                    '**/@vscode/vsce-sign/bin/*'
                ],
                ['**/*.mk'],
                [
                    'node_modules/vsda/**', // retain copy of `vsda` in node_modules for internal use
                    // The sandbox runtime is spawned as a standalone Node subprocess (no ASAR
                    // resolution hook), so it and its transitive JS dependencies must remain as
                    // real files under `node_modules`. Keep them duplicated out of the archive.
                    'node_modules/@vscode/sandbox-runtime/**', // includes its nested `commander`
                    'node_modules/@pondwader/socks5-server/**',
                    'node_modules/shell-quote/**',
                    'node_modules/zod/**'
                ],
                'node_modules.asar'
            )
        );

    const mergeStreams = [Readable.from([manifest, productFile]), license, api, telemetry, sources, deps];
    let all = merge(...mergeStreams);

    if (platform === 'win32') {
        all = merge(
            all,
            readFiles(
                [
                    'src/resources/win32/bower.ico',
                    'src/resources/win32/c.ico',
                    'src/resources/win32/code.ico',
                    'src/resources/win32/config.ico',
                    'src/resources/win32/cpp.ico',
                    'src/resources/win32/csharp.ico',
                    'src/resources/win32/css.ico',
                    'src/resources/win32/default.ico',
                    'src/resources/win32/go.ico',
                    'src/resources/win32/html.ico',
                    'src/resources/win32/jade.ico',
                    'src/resources/win32/java.ico',
                    'src/resources/win32/javascript.ico',
                    'src/resources/win32/json.ico',
                    'src/resources/win32/less.ico',
                    'src/resources/win32/markdown.ico',
                    'src/resources/win32/php.ico',
                    'src/resources/win32/powershell.ico',
                    'src/resources/win32/python.ico',
                    'src/resources/win32/react.ico',
                    'src/resources/win32/ruby.ico',
                    'src/resources/win32/sass.ico',
                    'src/resources/win32/shell.ico',
                    'src/resources/win32/sql.ico',
                    'src/resources/win32/typescript.ico',
                    'src/resources/win32/vue.ico',
                    'src/resources/win32/xml.ico',
                    'src/resources/win32/yaml.ico',
                    'src/resources/win32/code_70x70.png',
                    'src/resources/win32/code_150x150.png'
                ],
                { base: 'src' }
            )
        );
    } else if (platform === 'linux') {
        const policyDest = readFiles('.build/policies/linux/**', { base: '.build/policies/linux' }).pipe(
            rename((f) => (f.dirname = `policies/${f.dirname}`))
        );
        all = merge(all, readFiles('src/resources/linux/code.png', { base: 'src' }), policyDest);
    } else if (platform === 'darwin') {
        const shortcut = readFiles('src/resources/darwin/bin/code.sh')
            .pipe(replace('@@APPNAME@@', product.applicationName))
            .pipe(replace('@@NAME@@', product.nameShort))
            .pipe(rename('bin/' + product.applicationName));
        const policyDest = readFiles('.build/policies/darwin/**', { base: '.build/policies/darwin' }).pipe(
            rename((f) => (f.dirname = `policies/${f.dirname}`))
        );
        all = merge(all, shortcut, policyDest);
    }

    let result: NodeJS.ReadWriteStream = all
        .pipe(filter(['**', '!**/.github/**'], { dot: true })) // https://github.com/microsoft/vscode/issues/116523
        .pipe(rename((file) => (file.dirname = path.join(app, file.dirname))));

    if (platform === 'linux') {
        result = merge(
            result,
            readFiles('src/resources/completions/bash/code', { base: '.' })
                .pipe(replace('@@APPNAME@@', product.applicationName))
                .pipe(
                    rename(function (f) {
                        f.basename = product.applicationName;
                    })
                )
        );

        result = merge(
            result,
            readFiles('src/resources/completions/zsh/_code', { base: '.' })
                .pipe(replace('@@APPNAME@@', product.applicationName))
                .pipe(
                    rename(function (f) {
                        f.basename = '_' + product.applicationName;
                    })
                )
        );
    }

    if (platform === 'win32') {
        result = merge(
            result,
            readFiles('src/resources/win32/bin/code.js', { base: 'src/resources/win32', allowEmpty: true })
        );

        if (versionedResourcesFolder) {
            result = merge(
                result,
                readFiles('src/resources/win32/versioned/bin/code.cmd', { base: 'src/resources/win32/versioned' })
                    .pipe(replace('@@NAME@@', product.nameShort))
                    .pipe(replace('@@VERSIONFOLDER@@', versionedResourcesFolder))
                    .pipe(
                        rename(function (f) {
                            f.basename = product.applicationName;
                        })
                    )
            );

            result = merge(
                result,
                readFiles('src/resources/win32/versioned/bin/code.sh', { base: 'src/resources/win32/versioned' })
                    .pipe(replace('@@NAME@@', product.nameShort))
                    .pipe(replace('@@PRODNAME@@', product.nameLong))
                    .pipe(replace('@@VERSION@@', version))
                    .pipe(replace('@@COMMIT@@', String(commit)))
                    .pipe(replace('@@APPNAME@@', product.applicationName))
                    .pipe(replace('@@VERSIONFOLDER@@', versionedResourcesFolder))
                    .pipe(replace('@@SERVERDATAFOLDER@@', product.serverDataFolderName || '.vscode-remote'))
                    .pipe(replace('@@QUALITY@@', quality!))
                    .pipe(
                        rename(function (f) {
                            f.basename = product.applicationName;
                            f.extname = '';
                        })
                    )
            );
        } else {
            result = merge(
                result,
                readFiles('src/resources/win32/bin/code.cmd', { base: 'src/resources/win32' })
                    .pipe(replace('@@NAME@@', product.nameShort))
                    .pipe(
                        rename(function (f) {
                            f.basename = product.applicationName;
                        })
                    )
            );

            result = merge(
                result,
                readFiles('src/resources/win32/bin/code.sh', { base: 'src/resources/win32' })
                    .pipe(replace('@@NAME@@', product.nameShort))
                    .pipe(replace('@@PRODNAME@@', product.nameLong))
                    .pipe(replace('@@VERSION@@', version))
                    .pipe(replace('@@COMMIT@@', String(commit)))
                    .pipe(replace('@@APPNAME@@', product.applicationName))
                    .pipe(replace('@@SERVERDATAFOLDER@@', product.serverDataFolderName || '.vscode-remote'))
                    .pipe(replace('@@QUALITY@@', String(quality)))
                    .pipe(
                        rename(function (f) {
                            f.basename = product.applicationName;
                            f.extname = '';
                        })
                    )
            );
        }

        result = merge(
            result,
            readFiles('src/desktop/packaging/win32/VisualElementsManifest.xml', { base: 'src/desktop/packaging/win32' })
                .pipe(replace('@@VERSIONFOLDER@@', versionedResourcesFolder ? `${versionedResourcesFolder}\\` : ''))
                .pipe(rename(product.nameShort + '.VisualElementsManifest.xml'))
        );

        result = merge(
            result,
            readFiles('.build/policies/win32/**', { base: '.build/policies/win32' }).pipe(
                rename((f) => (f.dirname = `policies/${f.dirname}`))
            )
        );

        if (quality === 'stable' || quality === 'insider') {
            result = merge(result, readFiles('.build/win32/appx/**', { base: '.build/win32' }));
            const rawVersion = version.replace(/-\w+$/, '').split('.');
            const appxVersion = `${rawVersion[0]}.0.${rawVersion[1]}.${rawVersion[2]}`;
            result = merge(
                result,
                readFiles('src/desktop/packaging/win32/appx/AppxManifest.xml', { base: '.' })
                    .pipe(replace('@@AppxPackageName@@', product.win32AppUserModelId))
                    .pipe(replace('@@AppxPackageVersion@@', appxVersion))
                    .pipe(replace('@@AppxPackageDisplayName@@', product.nameLong))
                    .pipe(replace('@@AppxPackageDescription@@', product.win32NameVersion))
                    .pipe(replace('@@ApplicationIdShort@@', product.win32RegValueName))
                    .pipe(replace('@@ApplicationExe@@', product.nameShort + '.exe'))
                    .pipe(
                        replace(
                            '@@FileExplorerContextMenuID@@',
                            quality === 'stable' ? 'OpenWithCode' : 'OpenWithCodeInsiders'
                        )
                    )
                    .pipe(
                        replace(
                            '@@FileExplorerContextMenuCLSID@@',
                            (product as { win32ContextMenu?: Record<string, { clsid: string }> }).win32ContextMenu![
                                arch
                            ].clsid
                        )
                    )
                    .pipe(
                        replace(
                            '@@FileExplorerContextMenuDLL@@',
                            `${quality === 'stable' ? 'code' : 'code_insider'}_explorer_command_${arch}.dll`
                        )
                    )
                    .pipe(rename((f) => (f.dirname = `appx/manifest`)))
            );
        }
    } else if (platform === 'linux') {
        result = merge(
            result,
            readFiles('src/resources/linux/bin/code.sh', { base: '.' })
                .pipe(replace('@@PRODNAME@@', product.nameLong))
                .pipe(replace('@@APPNAME@@', product.applicationName))
                .pipe(rename('bin/' + product.applicationName))
        );
    }

    result = inlineMeta(result, {
        targetPaths: getBootstrapEntryPointsForTarget('desktop').map((entry) => `${entry}.js`),
        packageJson: manifest.contents.toString()
    });

    await streamToPromise(result.pipe(writeFiles(destination)));
    return app;
}

const targets = ['win32-x64', 'win32-arm64', 'darwin-x64', 'darwin-arm64', 'linux-x64', 'linux-armhf', 'linux-arm64'];

if (import.meta.main) await packageDesktop(process.argv[2] ?? 'vscode-min');

export async function packageDesktop(name: string) {
    const host = `${process.platform}-${process.arch}`;
    if (name === '--list') {
        console.log(
            [
                ...(targets.includes(host) ? ['vscode', 'vscode-min'] : []),
                ...targets.flatMap((target) => packageVariants(`vscode-${target}`)),
                ...(await import('./linux.ts')).linuxPackages,
                ...(await import('./windows.ts')).windowsPackages,
                'vscode-translations-export',
                'vscode-translations-import'
            ]
                .sort()
                .join('\n')
        );
        return;
    }
    if (name === 'vscode-translations-export') return exportTranslations();
    if (name === 'vscode-translations-import') return streamToPromise(importTranslations());
    if (name === 'vscode' || name === 'vscode-min') name = `vscode-${host}${name.slice(6)}`;
    const target = targets.find((target) => packageVariants(`vscode-${target}`).includes(name));
    if (!target) {
        if (name.startsWith('vscode-linux-')) return (await import('./linux.ts')).packageLinux(name);
        if (name.startsWith('vscode-win32-')) return (await import('./windows.ts')).packageWindows(name);
        throw new Error(`Unknown desktop target: ${name}`);
    }
    await buildDesktop(
        target,
        path.join(path.dirname(root), `VSCode-${target}`),
        name.includes('-min'),
        name.endsWith('-ci')
    );
}

async function buildDesktop(target: string, destination: string, min: boolean, skipBundle: boolean) {
    const [platform, arch] = target.split('-');
    if (!skipBundle) {
        copyCodicons();
        await prepareExtensions();
        await writeISODate(productOutput);
        await runBundle('desktop', min, min && isCI ? `${sourceMappingURLBase}/core` : undefined);
    }
    await packageNativeExtensions();
    await removeOutput(destination);
    const app = await packageApp(platform, arch, bundleDirectory('desktop', min), destination);
    const resources = getVersionedResourcesFolder(platform, commit!);
    if (platform === 'win32') await patchWin32Dependencies(destination, app);
    if (shouldGenerateNodeCompileCache(platform, arch, product)) {
        await generateNodeCompileCache(platform, destination, resources, product);
    }
    return { destination, app };
}

export async function prepareInstaller(platform: 'linux' | 'win32' | 'darwin') {
    const arch = process.arch;
    if (platform !== process.platform || (arch !== 'x64' && arch !== 'arm64')) {
        throw new Error(`Build the ${platform} installer on a ${platform} x64 or arm64 host`);
    }
    process.chdir(root);
    const target = `${platform}-${arch}`;
    const { destination, app } = await buildDesktop(target, path.join(root, '.build/desktop', target), true, false);
    const appPath = path.relative(root, path.join(destination, app)).split(path.sep).join('/');
    await $`bash src/artcraft/build/install.sh ${appPath}`;
    await fs.promises.mkdir('dist', { recursive: true });
    return { destination, arch };
}

async function exportTranslations() {
    await (await import('./product.ts')).buildProduct(false);
    await packageDesktopExtensions();
    const pathToMetadata = path.join(productOutput, 'nls.metadata.json');
    const extensions = fs.globSync('.build/extensions/*');
    const pathToSetup = 'src/desktop/packaging/win32/i18n/messages.en.isl';

    await streamToPromise(
        merge(
            readFiles(pathToMetadata).pipe(i18n.createXlfFilesForCoreBundle()),
            readFiles(pathToSetup).pipe(i18n.createXlfFilesForIsl()),
            Readable.from(extensions).pipe(i18n.createXlfFilesForExtensions())
        ).pipe(writeFiles('../vscode-translations-export'))
    );
}

function importTranslations() {
    const { values: options } = parseArgs({
        options: { location: { type: 'string', default: '../vscode-translations-import' } },
        strict: false
    });
    return merge(
        [...i18n.defaultLanguages, ...i18n.extraLanguages].map((language) => {
            const id = language.id;
            return readFiles(`${options.location}/${id}/vscode-setup/messages.xlf`)
                .pipe(i18n.prepareIslFiles(language))
                .pipe(writeFiles(`./src/desktop/packaging/win32/i18n`));
        })
    );
}

function packageVariants(name: string) {
    return [name, `${name}-ci`, `${name}-min`, `${name}-min-ci`];
}
