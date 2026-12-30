/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as fs from 'fs';
import { Readable } from 'node:stream';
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
import { prepareElectron } from './electron.ts';
import { getElectronVersion } from './electronVersion.ts';
import { generateNodeCompileCache, shouldGenerateNodeCompileCache } from './nodeCompileCache.ts';
import {
    ensureOSProxyResolverPlatformPackage,
    getOSProxyResolverExcludeFilter,
    getOSProxyResolverPlatformFiles
} from './osProxyResolver.ts';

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
    const quality = (product as { quality?: string }).quality;
    const version = quality && quality !== 'stable' ? `${packageJson.version}-${quality}` : packageJson.version;
    await ensureOSProxyResolverPlatformPackage(platform, arch);
    const app = await prepareElectron(destination, arch);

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

    const extensions = readFiles(['.build/extensions/**'], { base: '.build', dot: true });

    const sourceFilterPattern = isCI ? ['**', '!**/*.{js,css}.map'] : ['**'];
    const sources = merge(src, extensions).pipe(filter(sourceFilterPattern, { dot: true }));

    const name = product.nameShort;
    const packageJsonUpdates: Record<string, unknown> = { name, version, main: './out/main.js' };

    packageJsonUpdates.desktopName = `${product.applicationName}.desktop`;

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
    const api = readFiles('web/workbench/src/api/vscode-dts/vscode.d.ts').pipe(rename('out/vscode-dts/vscode.d.ts'));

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
                    '**/*.wasm',
                    '**/@vscode/vsce-sign/bin/*'
                ],
                ['**/*.mk'],
                [
                    'node_modules/vsda/**' // retain copy of `vsda` in node_modules for internal use
                ],
                'node_modules.asar'
            )
        );

    const mergeStreams = [Readable.from([manifest, productFile]), license, api, telemetry, sources, deps];
    let all = merge(...mergeStreams);

    const policyDest = readFiles('.build/policies/linux/**', { base: '.build/policies/linux' }).pipe(
        rename((f) => (f.dirname = `policies/${f.dirname}`))
    );
    all = merge(all, readFiles('web/desktop/resources/linux/code.png', { base: 'web/desktop' }), policyDest);
    let result: NodeJS.ReadWriteStream = all
        .pipe(filter(['**', '!**/.github/**'], { dot: true })) // https://github.com/microsoft/vscode/issues/116523
        .pipe(rename((file) => (file.dirname = path.join(app, file.dirname))));

    result = merge(
        result,
        readFiles('web/desktop/resources/completions/bash/code', { base: '.' })
            .pipe(replace('@@APPNAME@@', product.applicationName))
            .pipe(rename(`src/resources/completions/bash/${product.applicationName}`))
    );

    result = merge(
        result,
        readFiles('web/desktop/resources/completions/zsh/_code', { base: '.' })
            .pipe(replace('@@APPNAME@@', product.applicationName))
            .pipe(rename(`src/resources/completions/zsh/_${product.applicationName}`))
    );
    result = merge(
        result,
        readFiles('web/desktop/resources/linux/bin/code.sh', { base: '.' })
            .pipe(replace('@@PRODNAME@@', product.nameLong))
            .pipe(replace('@@APPNAME@@', product.applicationName))
            .pipe(rename('bin/' + product.applicationName))
    );

    result = inlineMeta(result, {
        targetPaths: getBootstrapEntryPointsForTarget('desktop').map((entry) => `${entry}.js`),
        packageJson: manifest.contents.toString()
    });

    await streamToPromise(result.pipe(writeFiles(destination)));
    return app;
}

const targets = ['linux-x64', 'linux-armhf', 'linux-arm64'];

if (import.meta.main) await packageDesktop(process.argv[2] ?? 'vscode-min');

export async function packageDesktop(name: string) {
    const host = `${process.platform}-${process.arch}`;
    if (name === '--list') {
        console.log(
            [
                ...(targets.includes(host) ? ['vscode', 'vscode-min'] : []),
                ...targets.flatMap((target) => packageVariants(`vscode-${target}`)),
                ...(await import('./linux.ts')).linuxPackages,
                'vscode-translations-export'
            ]
                .sort()
                .join('\n')
        );
        return;
    }
    if (name === 'vscode-translations-export') return exportTranslations();
    if (name === 'vscode' || name === 'vscode-min') name = `vscode-${host}${name.slice(6)}`;
    const target = targets.find((target) => packageVariants(`vscode-${target}`).includes(name));
    if (!target) {
        if (name.startsWith('vscode-linux-')) return (await import('./linux.ts')).packageLinux(name);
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
    if (shouldGenerateNodeCompileCache(platform, arch, product)) {
        await generateNodeCompileCache(destination, product);
    }
    return { destination, app };
}

export async function prepareInstaller() {
    const platform = 'linux';
    const arch = process.arch;
    if (platform !== process.platform || (arch !== 'x64' && arch !== 'arm64')) {
        throw new Error(`Build the ${platform} installer on a ${platform} x64 or arm64 host`);
    }
    process.chdir(root);
    const target = `${platform}-${arch}`;
    const { destination, app } = await buildDesktop(target, path.join(root, '.build/desktop', target), true, false);
    const appPath = path.relative(root, path.join(destination, app)).split(path.sep).join('/');
    await $`bash web/artcraft/build/install.sh ${appPath}`;
    await fs.promises.mkdir('dist', { recursive: true });
    return { destination, arch };
}

async function exportTranslations() {
    await (await import('./product.ts')).buildProduct(false);
    await packageDesktopExtensions();
    const pathToMetadata = path.join(productOutput, 'nls.metadata.json');
    const extensions = fs.globSync('.build/extensions/*');

    await streamToPromise(
        merge(
            readFiles(pathToMetadata).pipe(i18n.createXlfFilesForCoreBundle()),
            Readable.from(extensions).pipe(i18n.createXlfFilesForExtensions())
        ).pipe(writeFiles('../vscode-translations-export'))
    );
}

function packageVariants(name: string) {
    return [name, `${name}-ci`, `${name}-min`, `${name}-min-ci`];
}
