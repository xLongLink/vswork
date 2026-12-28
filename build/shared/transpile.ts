/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { pathToFileURL } from 'node:url';
import * as path from 'path';

import { build, write } from 'bun';

import { watchBuild } from '../lib/watchBuild.ts';
import { linkModules, moduleRoots, runtimePath, workspaceDependencies } from './layout.ts';

export const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/** Keeps build I/O comfortably below the Windows CRT's 8192 file-handle limit. */
export const MAX_CONCURRENT_FILE_OPERATIONS = 256;

export async function transpileFiles(
    root: string,
    outDir: string | ((source: string) => string),
    entrypoints: string[],
    embedSources = false
): Promise<void> {
    if (!entrypoints.length) {
        return;
    }
    const { outputs } = await build({
        root,
        entrypoints,
        external: ['*'],
        target: 'browser',
        format: 'esm',
        tsconfig: path.resolve(import.meta.dirname, '../../build/config/tsconfig.json'),
        sourcemap: 'external'
    });
    await mapWithConcurrency(outputs, MAX_CONCURRENT_FILE_OPERATIONS, async (output) => {
        if (output.kind !== 'entry-point') {
            return;
        }
        const map = (await output.sourcemap!.json()) as { sources: string[]; sourcesContent?: string[] };
        if (!embedSources || map.sources.length) {
            map.sources = [path.resolve(root, output.path.replace(/\.js$/, '.ts'))];
        }
        if (!embedSources) {
            delete map.sourcesContent;
        }
        const encoded = Buffer.from(JSON.stringify(map)).toString('base64');
        const source = output.path.replaceAll('\\', '/').replace(/^\.\//, '');
        const code = linkModules(source, adjustEsmUrl(await output.text()));
        const destination = typeof outDir === 'string' ? path.join(outDir, runtimePath(source)) : outDir(source);
        await write(destination, `${code}//# sourceMappingURL=data:application/json;base64,${encoded}\n`);
    });
}

export async function copyFile(srcPath: string, destPath: string, compile = false): Promise<void> {
    await fs.promises.mkdir(path.dirname(destPath), { recursive: true });

    if (compile || needsBomAdded(srcPath)) {
        let content = await fs.promises.readFile(srcPath);
        if (content.subarray(0, 3).equals(UTF8_BOM)) content = content.subarray(3);
        if (needsBomAdded(srcPath)) content = Buffer.concat([UTF8_BOM, content]);
        if (compile && srcPath.endsWith('.js') && !srcPath.includes('fixtures')) {
            content = Buffer.concat([content, Buffer.from(`\n//# sourceURL=${pathToFileURL(srcPath)}`)]);
        }
        return fs.promises.writeFile(destPath, content);
    }
    await fs.promises.copyFile(srcPath, destPath);
}

export async function mapWithConcurrency<T, R>(
    items: readonly T[],
    concurrency: number,
    task: (item: T, index: number) => Promise<R>
): Promise<R[]> {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
        throw new RangeError('Concurrency must be a positive integer.');
    }

    const results = new Array<R>(items.length);
    let nextIndex = 0;
    let firstError: { value: unknown } | undefined;

    async function worker(): Promise<void> {
        while (!firstError && nextIndex < items.length) {
            const index = nextIndex++;
            try {
                results[index] = await task(items[index], index);
            } catch (error) {
                firstError ??= { value: error };
            }
        }
    }

    const workerCount = Math.min(concurrency, items.length);
    await Promise.all(Array.from({ length: workerCount }, worker));

    if (firstError) {
        throw firstError.value;
    }

    return results;
}

export function isClientSource(file: string): boolean {
    const [root, name, dir] = file.split('/');
    return (
        root === 'src' &&
        !['artcraft', 'cli', 'extensions', 'resources'].includes(name) &&
        (!moduleRoots.has(name) || dir === 'src' || dir === 'tests') &&
        !file.includes('/node_modules/')
    );
}

export function watchClientSources(buildClient: (changes: string[]) => Promise<void>) {
    return watchBuild('src', buildClient, (file) =>
        isClientSource(path.relative(process.cwd(), file).replaceAll('\\', '/'))
    );
}

export function workspaceOutput(source: string): string | undefined {
    const [name, dir] = source.split('/');
    if (dir === 'src' && moduleRoots.has(name)) {
        return path.join('src', name, 'dist', runtimePath(source));
    }
    return undefined;
}

export function clientFiles(
    exclude: string[] = [],
    cwd = path.resolve('src'),
    components = [...moduleRoots.keys()],
    includeShared = true
) {
    const sources: string[] = [];
    const resources: string[] = [];
    const patterns = components.map((name) => `${name}/{src,tests}/**/*`);
    if (includeShared) {
        patterns.push('typings/**/*', 'vscode-dts/**/*');
    }
    for (const entry of fs.globSync(patterns, {
        cwd,
        withFileTypes: true,
        exclude: ['**/node_modules/**', ...exclude]
    })) {
        const file = path.join(entry.parentPath, entry.name);
        if (entry.isDirectory() || (entry.isSymbolicLink() && fs.statSync(file).isDirectory())) {
            continue;
        }
        if (file.endsWith('.ts') && !file.endsWith('.d.ts')) {
            sources.push(file);
        } else {
            resources.push(file);
        }
    }
    return { sources, resources };
}

// Release bundlers consume the same module tree as the unbundled editor, before TypeScript emit.
export function stageSources(target: string): string {
    if (!/^[a-z0-9-]+$/.test(target)) {
        throw new Error(`Invalid build target: ${target}`);
    }
    const cwd = path.resolve(import.meta.dirname, '../../src');
    const root = path.resolve(cwd, '..', `out-src-${target}`);
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({ extends: '../build/config/tsconfig.json' }));
    const components = new Map([
        ['server-web', ['server', 'web']],
        ['mobile', ['sessions']],
        ['mobile-check', ['sessions']],
        ['monaco', ['editor']]
    ]);
    const roots = components.get(target) ?? (target.endsWith('-test') ? [...moduleRoots.keys()] : [target]);
    const { sources, resources } = clientFiles(['*/tests/**'], cwd, workspaceDependencies(cwd, roots));
    for (const file of [...sources, ...resources]) {
        const source = path.relative(cwd, file).replaceAll('\\', '/');
        const destination = path.join(root, runtimePath(source));
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        if (file.endsWith('.ts')) {
            fs.writeFileSync(destination, linkModules(source, fs.readFileSync(file, 'utf8')));
        } else {
            fs.copyFileSync(file, destination);
        }
    }
    return root;
}

export async function applyIncrementalClientChanges(
    repoRoot: string,
    outDir: string,
    changedPaths: readonly string[]
): Promise<void> {
    const destinations = new Set<string>();
    for (const changedPath of changedPaths) {
        if (!isClientSource(changedPath)) {
            continue;
        }
        destinations.add(getOutputRelativePath(changedPath.slice('src/'.length)));
    }

    const operations = await mapWithConcurrency(
        [...destinations],
        MAX_CONCURRENT_FILE_OPERATIONS,
        async (destination) => {
            const destinationPath = path.join(repoRoot, outDir, runtimePath(destination));
            const dist = outDir === 'out' ? workspaceOutput(destination) : undefined;
            const outputs = dist ? [destinationPath, path.join(repoRoot, dist)] : [destinationPath];
            const resourceSource = path.join(repoRoot, 'src', destination);

            if (!resourceSource.endsWith('.ts') && (await isFile(resourceSource))) {
                return { outputs, sourcePath: resourceSource, kind: 'copy' as const };
            }

            if (destination.endsWith('.js')) {
                const typeScriptSource = path.join(repoRoot, 'src', destination.slice(0, -'.js'.length) + '.ts');
                if ((await isFile(typeScriptSource)) && !typeScriptSource.endsWith('.d.ts')) {
                    return { outputs, sourcePath: typeScriptSource, kind: 'transpile' as const };
                }
            }

            if (await isFile(resourceSource)) {
                return { outputs, sourcePath: resourceSource, kind: 'copy' as const };
            }

            return { outputs, kind: 'remove' as const };
        }
    );

    for (const operation of operations) {
        if (operation.kind === 'remove') {
            for (const file of operation.outputs) {
                await fs.promises.rm(file, { recursive: true, force: true });
            }
        }
    }
    for (const operation of operations) {
        for (const file of operation.outputs) {
            if (operation.kind !== 'remove' && (await isDirectory(file))) {
                await fs.promises.rm(file, { recursive: true, force: true });
            }
        }
    }

    const sources = operations.flatMap((operation) => (operation.kind === 'transpile' ? [operation.sourcePath] : []));
    await transpileFiles(path.join(repoRoot, 'src'), path.join(repoRoot, outDir), sources);
    await mapWithConcurrency(operations, MAX_CONCURRENT_FILE_OPERATIONS, async (operation) => {
        if (operation.kind === 'copy') {
            await copyFile(operation.sourcePath, operation.outputs[0]);
        }
        if (operation.kind !== 'remove' && operation.outputs[1]) {
            await copyFile(operation.outputs[0], operation.outputs[1]);
        }
    });
}

export function getOutputRelativePath(sourceRelativePath: string): string {
    return sourceRelativePath.endsWith('.ts') && !sourceRelativePath.endsWith('.d.ts')
        ? sourceRelativePath.slice(0, -'.ts'.length) + '.js'
        : sourceRelativePath;
}

function adjustEsmUrl(code: string): string {
    return code.replace(/\.ts(\?esm['"])/g, '.js$1');
}

export function needsBomAdded(filePath: string): boolean {
    return /([/\\])tests?\1.*utf8/.test(filePath);
}

async function isFile(filePath: string): Promise<boolean> {
    try {
        return (await fs.promises.stat(filePath)).isFile();
    } catch (error) {
        if (isPathMissing(error)) {
            return false;
        }
        throw error;
    }
}

async function isDirectory(filePath: string): Promise<boolean> {
    try {
        return (await fs.promises.stat(filePath)).isDirectory();
    } catch (error) {
        if (isPathMissing(error)) {
            return false;
        }
        throw error;
    }
}

function isPathMissing(error: unknown): error is NodeJS.ErrnoException {
    return error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}
