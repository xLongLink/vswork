/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';

import { $ } from 'bun';

import product from '../../product.json' with { type: 'json' };
import { prepareDistribution, webAssets } from '../bundle/distribution.ts';
import { getBootstrapEntryPointsForTarget } from '../bundle/targets.ts';
import { nodeModuleGlobs } from '../config/nodeModules.ts';
import { readFiles, writeFiles } from '../lib/buildFiles.ts';
import { readISODate } from '../lib/date.ts';
import { getProductionDependencies, toPackagedLayout } from '../lib/dependencies.ts';
import { filter, readManifest, rename, replace } from '../lib/fileTransforms.ts';
import { inlineMeta } from '../lib/inlineMeta.ts';
import { computeNLSMetadataHash } from '../lib/nlsMetadata.ts';
import { getRipgrepExcludeFilter } from '../lib/ripgrep.ts';
import { merge } from '../lib/streams.ts';
import * as util from '../lib/util.ts';
import { patchWin32Dependencies } from '../lib/win32Resources.ts';
import { ensureNode } from './node.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const REMOTE_FOLDER = path.join(REPO_ROOT, 'build/runtimes/server');
const { platform, arch } = process;

async function packageServer(target: 'server' | 'server-web', nodePath: string, destination: string) {
    const { commit, version, bundle: sourceFolderName } = await prepareDistribution(target);
    await util.rimraf(destination);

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

    extensionPaths.push('.build/extensions/node_modules/**');
    const extensions = readFiles(extensionPaths, { base: '.build', dot: true });
    const sources = merge(src, extensions).pipe(filter(['**', '!**/*.{js,css}.map'], { dot: true }));

    const manifest = readManifest('build/runtimes/server/package.json', {
        name: product.nameShort,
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

    const windows = platform === 'win32';
    const suffix = windows ? '.cmd' : platform === 'darwin' ? '-darwin.sh' : '-linux.sh';
    const executable = windows ? '.cmd' : '';
    function launcher(source: string, output: string) {
        const script = readFiles(`src/resources/server/bin/${source}${suffix}`, { base: '.' })
            .pipe(replace('@@VERSION@@', version))
            .pipe(replace('@@COMMIT@@', commit ?? ''))
            .pipe(replace('@@APPNAME@@', product.applicationName))
            .pipe(rename(`bin/${output}`));
        return windows ? script : script.pipe(util.setExecutableBit());
    }
    const files = [
        Readable.from([manifest, productFile]),
        license,
        sources,
        deps,
        node,
        launcher('remote-cli/code', `remote-cli/${product.applicationName}${executable}`),
        launcher('helpers/browser', windows ? 'helpers/browser.cmd' : 'helpers/browser.sh'),
        launcher('code-server', `${product.serverApplicationName}${executable}`)
    ];
    if (platform === 'linux') files.push(launcher('helpers/check-requirements', 'helpers/check-requirements.sh'));
    if (target === 'server-web') {
        files.push(
            readFiles(
                webAssets.map((name) => `src/resources/server/${name}`),
                { base: 'src' }
            )
        );
    }
    const result = inlineMeta(merge(...files), {
        targetPaths: getBootstrapEntryPointsForTarget(target).map((entry) => `${entry}.js`),
        packageJson: manifest.contents.toString()
    });

    await util.streamToPromise(result.pipe(writeFiles(destination)));
}

if (import.meta.main) {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length && args[0] !== '--web')) {
        throw new Error('Usage: bun build/server/index.ts [--web]');
    }
    process.chdir(REPO_ROOT);
    const target = args.includes('--web') ? 'server-web' : 'server';
    const destination = `dist/${target}`;
    await packageServer(target, await ensureNode(), destination);
    if (platform === 'win32') await patchWin32Dependencies(destination);
    if (target === 'server-web') {
        await $`bash src/artcraft/build/install.sh ${destination}`;
        if (platform === 'linux') await $`bash build/server/linux.sh ${destination}`;
    }
    console.log(destination);
}
