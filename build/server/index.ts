/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';

import { $ } from 'bun';

import packageJson from '../../package.json' with { type: 'json' };
import product from '../../product.json' with { type: 'json' };
import { packageNativeExtensions, prepareExtensions } from '../../src/extensions/build/package.mts';
import { runBundle } from '../bundle/run.ts';
import { bundleDirectory, getBootstrapEntryPointsForTarget } from '../bundle/targets.ts';
import { nodeModuleGlobs } from '../config/nodeModules.ts';
import { writeApiProposalNames } from '../lib/apiProposalNames.ts';
import { readFiles, writeFiles } from '../lib/buildFiles.ts';
import { readISODate, writeISODate } from '../lib/date.ts';
import { getProductionDependencies, toPackagedLayout } from '../lib/dependencies.ts';
import { filter, readManifest, rename, replace } from '../lib/fileTransforms.ts';
import { getVersion } from '../lib/getVersion.ts';
import { inlineMeta } from '../lib/inlineMeta.ts';
import { computeNLSMetadataHash } from '../lib/nlsMetadata.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import { getRipgrepExcludeFilter } from '../lib/ripgrep.ts';
import { merge } from '../lib/streams.ts';
import * as util from '../lib/util.ts';
import { patchWin32Dependencies } from '../lib/win32Resources.ts';
import { ensureNode } from './node.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const commit = getVersion(REPO_ROOT);
const REMOTE_FOLDER = path.join(REPO_ROOT, 'build/runtimes/server');
const { platform, arch } = process;

function serverFiles(target: 'server' | 'server-web', nodePath: string, destination: string) {
    const sourceFolderName = bundleDirectory(target, true);

    const src = readFiles(sourceFolderName + '/**', { base: '.' })
        .pipe(
            rename(function (path) {
                path.dirname = path.dirname.replace(new RegExp('^' + sourceFolderName), 'out');
            })
        )
        .pipe(util.setExecutableBit(['**/*.sh']));

    const localWorkspaceExtensions = fs
        .globSync('src/extensions/*/package.json', { cwd: REPO_ROOT })
        .sort()
        .filter((extensionPath) => {
            if (target === 'server-web') return true;
            const { extensionKind, main, contributes } = JSON.parse(
                fs.readFileSync(path.join(REPO_ROOT, extensionPath), 'utf8')
            ) as { extensionKind?: string | string[]; main?: string; contributes?: Record<string, unknown> };
            const kind = Array.isArray(extensionKind) && extensionKind.length === 1 ? extensionKind[0] : extensionKind;
            if (kind === 'ui') return false;
            return (
                kind === 'workspace' ||
                !!main ||
                (!!contributes && ('debuggers' in contributes || 'jsonValidation' in contributes))
            );
        })
        .map((extensionPath) => path.basename(path.dirname(extensionPath)))
        .filter((name) => name !== 'copilot' && name !== 'vscode-api-tests' && name !== 'vscode-test-resolver');
    const builtInExtensions: Array<{ name: string; platforms?: string[]; clientOnly?: boolean }> =
        product.builtInExtensions;
    const marketplaceExtensions = builtInExtensions
        .filter((entry) => !entry.platforms || entry.platforms.includes(platform))
        .filter((entry) => !entry.clientOnly)
        .map((entry) => entry.name);
    const extensionPaths = [...localWorkspaceExtensions, ...marketplaceExtensions].map(
        (name) => `.build/extensions/${name}/**`
    );

    const extensions = readFiles(extensionPaths, { base: '.build', dot: true });
    const extensionsCommonDependencies = readFiles('.build/extensions/node_modules/**', { base: '.build', dot: true });
    const sources = merge(src, extensions, extensionsCommonDependencies).pipe(
        filter(['**', '!**/*.{js,css}.map'], { dot: true })
    );

    let version = packageJson.version;
    const quality = (product as typeof product & { quality?: string }).quality;

    if (quality && quality !== 'stable') {
        version += '-' + quality;
    }

    const name = product.nameShort;

    const manifest = readManifest('build/runtimes/server/package.json', {
        name,
        version,
        dependencies: undefined,
        optionalDependencies: undefined,
        type: 'module'
    });
    const productFile = readManifest('product.json', {
        commit,
        nlsMetadataHash: computeNLSMetadataHash(path.join(REPO_ROOT, sourceFolderName), commit),
        date: readISODate(sourceFolderName),
        version
    });

    const license = readFiles(['build/runtimes/server/LICENSE'], { base: 'build/runtimes/server', allowEmpty: true });

    const productionDependencies = getProductionDependencies(REMOTE_FOLDER);
    const dependenciesSrc = productionDependencies
        .map((d) => path.relative(REPO_ROOT, d.source))
        .map((d) => [`${d}/**`, `!${d}/**/{test,tests}/**`, `!${d}/.bin/**`])
        .flat();
    const cleanedDeps = readFiles(dependenciesSrc, { base: 'build/runtimes/server', dot: true })
        .pipe(toPackagedLayout(productionDependencies))
        // filter out unnecessary files, no source maps in server build
        .pipe(filter(['**', '!**/package-lock.json', '!**/*.{js,css}.map']))
        .pipe(filter(nodeModuleGlobs()));
    const deps = cleanedDeps
        .pipe(filter(getRipgrepExcludeFilter(platform, arch)))
        .pipe(util.updateDependencySourceMaps());

    const node = readFiles(`${nodePath}/**`, { base: nodePath, dot: true });

    const web =
        target === 'server-web'
            ? readFiles(
                  [
                      'src/resources/server/favicon.ico',
                      'src/resources/server/code-192.png',
                      'src/resources/server/code-512.png',
                      'src/resources/server/manifest.json'
                  ],
                  { base: 'src' }
              )
            : Readable.from([]);

    let result: NodeJS.ReadWriteStream = merge(
        Readable.from([manifest, productFile]),
        license,
        sources,
        deps,
        node,
        web
    );

    if (platform === 'win32') {
        result = merge(
            result,
            readFiles('src/resources/server/bin/remote-cli/code.cmd', { base: '.' })
                .pipe(replace('@@VERSION@@', version))
                .pipe(replace('@@COMMIT@@', commit || ''))
                .pipe(replace('@@APPNAME@@', product.applicationName))
                .pipe(rename(`bin/remote-cli/${product.applicationName}.cmd`)),
            readFiles('src/resources/server/bin/helpers/browser.cmd', { base: '.' })
                .pipe(replace('@@VERSION@@', version))
                .pipe(replace('@@COMMIT@@', commit || ''))
                .pipe(replace('@@APPNAME@@', product.applicationName))
                .pipe(rename(`bin/helpers/browser.cmd`)),
            readFiles('src/resources/server/bin/code-server.cmd', { base: '.' }).pipe(
                rename(`bin/${product.serverApplicationName}.cmd`)
            )
        );
    } else {
        result = merge(
            result,
            readFiles(
                `src/resources/server/bin/remote-cli/${platform === 'darwin' ? 'code-darwin.sh' : 'code-linux.sh'}`,
                { base: '.' }
            )
                .pipe(replace('@@VERSION@@', version))
                .pipe(replace('@@COMMIT@@', commit || ''))
                .pipe(replace('@@APPNAME@@', product.applicationName))
                .pipe(rename(`bin/remote-cli/${product.applicationName}`))
                .pipe(util.setExecutableBit()),
            readFiles(
                `src/resources/server/bin/helpers/${platform === 'darwin' ? 'browser-darwin.sh' : 'browser-linux.sh'}`,
                { base: '.' }
            )
                .pipe(replace('@@VERSION@@', version))
                .pipe(replace('@@COMMIT@@', commit || ''))
                .pipe(replace('@@APPNAME@@', product.applicationName))
                .pipe(rename(`bin/helpers/browser.sh`))
                .pipe(util.setExecutableBit()),
            readFiles(
                `src/resources/server/bin/${platform === 'darwin' ? 'code-server-darwin.sh' : 'code-server-linux.sh'}`,
                { base: '.' }
            )
                .pipe(rename(`bin/${product.serverApplicationName}`))
                .pipe(util.setExecutableBit())
        );
    }

    if (platform === 'linux') {
        result = merge(
            result,
            readFiles(`src/resources/server/bin/helpers/check-requirements-linux.sh`, { base: '.' })
                .pipe(rename(`bin/helpers/check-requirements.sh`))
                .pipe(util.setExecutableBit())
        );
    }

    result = inlineMeta(result, {
        targetPaths: getBootstrapEntryPointsForTarget(target).map((entry) => `${entry}.js`),
        packageJson: manifest.contents.toString()
    });

    return result.pipe(writeFiles(destination));
}

if (import.meta.main) {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length && args[0] !== '--web')) {
        throw new Error('Usage: bun build/server/index.ts [--web]');
    }
    process.chdir(REPO_ROOT);
    const target = args.includes('--web') ? 'server-web' : 'server';
    const destination = `dist/${target}`;
    const nodePath = await ensureNode();
    copyCodicons();
    writeApiProposalNames();
    await prepareExtensions();
    await writeISODate('out-build');
    await runBundle(target, true, `https://main.vscode-cdn.net/sourcemaps/${commit}/core`);
    await packageNativeExtensions();
    await util.rimraf(destination);
    await util.streamToPromise(serverFiles(target, nodePath, destination));
    if (platform === 'win32') await patchWin32Dependencies(destination);
    if (target === 'server-web') {
        await $`bash src/artcraft/build/install.sh ${destination}`;
        if (platform === 'linux') await $`bash build/server/linux.sh ${destination}`;
    }
    console.log(destination);
}
