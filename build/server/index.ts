/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { $ } from 'bun';

import product from '../../product.json' with { type: 'json' };
import { type BuildFile, readFiles, removeOutput, writeFiles } from '../../src/core/build/buildFiles.ts';
import { readISODate } from '../../src/core/build/date.ts';
import { getProductionDependencies, toPackagedLayout } from '../../src/core/build/dependencies.ts';
import { filter, packageFile, readManifest, updateDependencySourceMaps } from '../../src/core/build/fileTransforms.ts';
import { computeNLSMetadataHash } from '../../src/core/build/nls/nlsMetadata.ts';
import { nodeModuleGlobs } from '../../src/core/build/nodeModules.ts';
import { merge } from '../../src/core/build/streams.ts';
import { patchWin32Dependencies } from '../../src/desktop/build/win32Resources.ts';
import { ensureNode } from '../../src/server/build/node.ts';
import { prepareDistribution, webAssets } from '../../src/web/build/distribution.ts';
import { inlineMeta } from '../../src/workbench/build/inlineMeta.ts';
import { getRipgrepExcludeFilter } from '../../src/workbench/build/ripgrep.ts';
import { getBootstrapEntryPointsForTarget } from '../../src/workbench/build/targets.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const REMOTE_FOLDER = path.join(REPO_ROOT, 'build/runtimes/server');
const { platform, arch } = process;

async function packageServer(target: 'server' | 'server-web', nodePath: string, destination: string) {
    const { commit, version, bundle: sourceFolderName } = await prepareDistribution(target);
    await removeOutput(destination);

    const windows = platform === 'win32';
    const suffix = windows ? '.cmd' : platform === 'darwin' ? '-darwin.sh' : '-linux.sh';
    const executable = windows ? '.cmd' : '';
    async function launcher(source: string, output: string) {
        const script = await packageFile(`src/resources/server/bin/${source}${suffix}`, `bin/${output}`, {
            VERSION: version,
            COMMIT: commit ?? '',
            APPNAME: product.applicationName
        });
        if (!windows) script.mode = 0o755;
        return script;
    }
    const launchers = await Promise.all([
        launcher('remote-cli/code', `remote-cli/${product.applicationName}${executable}`),
        launcher('helpers/browser', windows ? 'helpers/browser.cmd' : 'helpers/browser.sh'),
        launcher('code-server', `${product.serverApplicationName}${executable}`)
    ]);
    if (platform === 'linux')
        launchers.push(await launcher('helpers/check-requirements', 'helpers/check-requirements.sh'));

    const src = readFiles(sourceFolderName + '/**', { base: sourceFolderName }).map((file: BuildFile) => {
        file.path = path.join(file.base, 'out', file.relative);
        if (file.path.endsWith('.sh')) file.mode = 0o755;
        return file;
    });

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
    const dependenciesSrc = productionDependencies.flatMap(({ source }) => {
        const dir = path.relative(REPO_ROOT, source);
        return [`${dir}/**`, `!${dir}/**/{test,tests}/**`, `!${dir}/.bin/**`];
    });
    const deps = readFiles(dependenciesSrc, { base: 'build/runtimes/server', dot: true })
        .pipe(toPackagedLayout(productionDependencies))
        // filter out unnecessary files, no source maps in server build
        .pipe(filter(['**', '!**/package-lock.json', '!**/*.{js,css}.map']))
        .pipe(filter(nodeModuleGlobs()))
        .pipe(filter(getRipgrepExcludeFilter(platform, arch)))
        .pipe(updateDependencySourceMaps());

    const node = readFiles(`${nodePath}/**`, { base: nodePath, dot: true });

    const files = [Readable.from([manifest, productFile, ...launchers]), license, sources, deps, node];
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

    await pipeline(result, writeFiles(destination));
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
