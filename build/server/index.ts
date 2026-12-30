/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { $ } from 'bun';

import { ensureNode } from '../../api/server/build/node.ts';
import product from '../../product.json' with { type: 'json' };
import { BuildFile, readFiles, removeOutput, writeFiles } from '../../web/core/build/buildFiles.ts';
import { readISODate } from '../../web/core/build/date.ts';
import { getProductionDependencies, toPackagedLayout } from '../../web/core/build/dependencies.ts';
import { filter, packageFile, readManifest, updateDependencySourceMaps } from '../../web/core/build/fileTransforms.ts';
import { computeNLSMetadataHash } from '../../web/core/build/nls/nlsMetadata.ts';
import { nodeModuleGlobs } from '../../web/core/build/nodeModules.ts';
import { merge } from '../../web/core/build/streams.ts';
import { prepareDistribution, webAssets } from '../../web/web/build/distribution.ts';
import { inlineMeta } from '../../web/workbench/build/inlineMeta.ts';
import { getRipgrepExcludeFilter } from '../../web/workbench/build/ripgrep.ts';
import { getBootstrapEntryPointsForTarget } from '../../web/workbench/build/targets.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const runtime = 'build/runtimes';
const { platform, arch } = process;

async function packageServer(target: 'server' | 'server-web', nodePath: string, destination: string) {
    const { commit, version, bundle: sourceFolderName } = await prepareDistribution(target);
    await removeOutput(destination);

    async function launcher(source: string, output: string) {
        const script = await packageFile(`api/server/resources/bin/${source}-linux.sh`, `bin/${output}`, {
            VERSION: version,
            COMMIT: commit ?? '',
            APPNAME: product.applicationName
        });
        script.mode = 0o755;
        return script;
    }
    const launchers = await Promise.all([
        launcher('remote-cli/code', `remote-cli/${product.applicationName}`),
        launcher('helpers/browser', 'helpers/browser.sh'),
        launcher('helpers/check-requirements', 'helpers/check-requirements.sh'),
        launcher('code-server', product.serverApplicationName)
    ]);

    const src = readFiles(sourceFolderName + '/**', { base: sourceFolderName }).map((file: BuildFile) => {
        file.path = path.join(file.base, 'out', file.relative);
        if (file.path.endsWith('.sh')) file.mode = 0o755;
        return file;
    });

    const localWorkspaceExtensions = fs
        .globSync('web/extensions/*/package.json', { cwd: REPO_ROOT })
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
    const extensionPaths = localWorkspaceExtensions.map((name) => `.build/extensions/${name}/**`);

    extensionPaths.push('.build/extensions/node_modules/**');
    const extensions = readFiles(extensionPaths, { base: '.build', dot: true });
    const sources = merge(src, extensions).pipe(filter(['**', '!**/*.{js,css}.map'], { dot: true }));

    const manifest = new BuildFile({
        path: 'package.json',
        contents: Buffer.from(
            JSON.stringify({ name: product.nameShort, version, private: true, type: 'module' }, null, 2)
        )
    });
    const productFile = readManifest('product.json', {
        commit,
        nlsMetadataHash: computeNLSMetadataHash(path.join(REPO_ROOT, sourceFolderName), commit),
        date: readISODate(sourceFolderName),
        version
    });

    const license = readFiles(product.licenseFileName, { base: '.' });

    const productionDependencies = getProductionDependencies(runtime);
    const dependenciesSrc = productionDependencies.flatMap(({ source }) => {
        const dir = path.relative(REPO_ROOT, source);
        return [`${dir}/**`, `!${dir}/**/{test,tests}/**`, `!${dir}/.bin/**`];
    });
    const deps = readFiles(dependenciesSrc, { base: runtime, dot: true })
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
                webAssets.map((name) => `web/web/resources/server/${name}`),
                { base: 'web/web' }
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
    if (target === 'server-web') {
        await $`bash web/artcraft/build/install.sh ${destination}`;
        await $`bash build/server/linux.sh ${destination}`;
    }
    console.log(destination);
}
