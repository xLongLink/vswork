/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtempDisposable, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { getGitCommitDate } from './date.ts';
import { clientOutput, moduleRoots, runtimePath, workspaceDependencies } from './layout.ts';
import {
    applyIncrementalClientChanges,
    clientFiles,
    copyFile,
    emitBundleInput,
    getOutputRelativePath,
    mapWithConcurrency,
    MAX_CONCURRENT_FILE_OPERATIONS,
    transpileFiles,
    watchClientSources,
    workspaceOutput
} from './transpile.ts';

function fingerprint(files: string[]) {
    const hash = new Bun.SHA256();
    for (const file of files.sort()) {
        const data = readFileSync(file);
        hash.update(JSON.stringify([file, data.length])).update(data);
    }
    return hash.digest('hex');
}

interface BuildStamp {
    file: string;
    input: string;
    outputs: string | string[];
}

function outputFingerprint(outputs: string | string[]) {
    return fingerprint(
        typeof outputs === 'string'
            ? [...new Bun.Glob('**/*').scanSync({ cwd: outputs, absolute: true, dot: true })]
            : outputs
    );
}

function isCurrent({ file, input, outputs }: BuildStamp) {
    if (!existsSync(file)) return false;
    const saved = readFileSync(file, 'utf8');
    if (!saved.startsWith(input)) return false;
    if (typeof outputs === 'string' ? !existsSync(outputs) : !outputs.every(existsSync)) return false;
    return saved === input + outputFingerprint(outputs);
}

export async function buildComponents(
    components: string[],
    {
        outDir,
        bundle = false,
        tests = false,
        repoRoot = process.cwd(),
        compile = false
    }: { outDir?: string; bundle?: boolean; tests?: boolean; repoRoot?: string; compile?: boolean } = {}
) {
    const root = path.join(repoRoot, 'src');
    const names = workspaceDependencies(root, components, tests);
    const { sources, resources } = clientFiles(
        [...(tests ? [] : ['*/tests/**']), ...(compile ? ['**/*.d.ts', '**/*.tsbuildinfo'] : [])],
        root,
        names,
        !!outDir
    );
    function destination(source: string) {
        const dist = workspaceOutput(source);
        if (!dist) {
            if (!outDir) {
                throw new Error(`No workspace output for ${source}`);
            }
            return path.resolve(repoRoot, outDir, runtimePath(source));
        }
        return path.join(repoRoot, dist);
    }
    const relative = (file: string) => path.relative(root, file).replaceAll('\\', '/');
    const files = [...sources, ...resources];
    const reused = new Set<string>();
    const rebuild = new Set(names);
    const stamps: BuildStamp[] = [];
    if (!compile) {
        const recipe =
            Bun.version +
            fingerprint(
                [
                    'components.ts',
                    'layout.ts',
                    'transpile.ts',
                    '../../../build/config/tsconfig.json',
                    '../../../build/config/tsconfig.base.json'
                ].map((file) => path.resolve(import.meta.dirname, file))
            );
        const cache = path.join(repoRoot, '.build/components');
        const groups = Map.groupBy(files, (file) => {
            const [name, tree] = relative(file).split('/', 2);
            return tree === 'src' && moduleRoots.has(name) ? name : undefined;
        });
        let assemblyInput = recipe;
        for (const name of names) {
            const production = groups.get(name);
            if (!production) continue;
            const hash = fingerprint(production);
            assemblyInput += hash;
            const stamp = {
                file: path.join(cache, `${name}.sha`),
                input: recipe + hash,
                outputs: path.join(root, name, 'dist')
            };
            if (components.length < moduleRoots.size && isCurrent(stamp)) {
                rebuild.delete(name);
                for (const file of production) reused.add(file);
            } else {
                stamps.push(stamp);
            }
        }
        if (tests && outDir === clientOutput && components.length === 1 && !bundle) {
            const stamp = {
                file: path.join(cache, `${components[0]}.tests.sha`),
                input: assemblyInput + fingerprint(groups.get(undefined) ?? []),
                outputs: files.map((file) =>
                    path.join(repoRoot, outDir, runtimePath(getOutputRelativePath(relative(file))))
                )
            };
            if (!rebuild.size && isCurrent(stamp)) return;
            stamps.push(stamp);
        }
    }
    const pending = (files: string[]) => (reused.size ? files.filter((file) => !reused.has(file)) : files);
    const pendingSources = pending(sources);
    await Promise.all([...rebuild].map((name) => rm(path.join(root, name, 'dist'), { recursive: true, force: true })));
    // Localization needs the linked TypeScript before Bun strips types and decorators.
    if (!compile) {
        await mapWithConcurrency(pendingSources, MAX_CONCURRENT_FILE_OPERATIONS, (file) =>
            emitBundleInput(repoRoot, relative(file))
        );
    }
    await transpileFiles(root, destination, pendingSources, compile);
    await mapWithConcurrency(pending(resources), MAX_CONCURRENT_FILE_OPERATIONS, (file) =>
        copyFile(file, destination(getOutputRelativePath(relative(file))), compile)
    );
    if (outDir) {
        await mapWithConcurrency(files, MAX_CONCURRENT_FILE_OPERATIONS, async (file) => {
            const source = relative(file);
            const entry = bundle ? source : getOutputRelativePath(source);
            const output = workspaceOutput(entry);
            if (output) await copyFile(path.join(repoRoot, output), path.resolve(repoRoot, outDir, runtimePath(entry)));
        });
    }
    for (const { file, input, outputs } of stamps) {
        await Bun.write(file, input + outputFingerprint(outputs));
    }
}

export async function assembleBundle(target: string, repoRoot = path.resolve(import.meta.dirname, '../../..')) {
    const components: Record<string, string[]> = {
        'server-web': ['server', 'web'],
        mobile: ['sessions'],
        'mobile-check': ['sessions'],
        monaco: ['editor']
    };
    if (!moduleRoots.has(target) && !Object.hasOwn(components, target))
        throw new Error(`Invalid build target: ${target}`);
    const tmp = path.join(repoRoot, '.build/tmp');
    await mkdir(tmp, { recursive: true });
    const stage = await mkdtempDisposable(path.join(tmp, `${target}-`));
    try {
        await Bun.write(
            path.join(stage.path, 'tsconfig.json'),
            JSON.stringify({ extends: '../../../build/config/tsconfig.json' })
        );
        await buildComponents(components[target] ?? [target], { repoRoot, outDir: stage.path, bundle: true });
        return stage;
    } catch (error) {
        await stage.remove();
        throw error;
    }
}

export async function transpileClient(outDir: string, excludeTests = false) {
    const start = Date.now();
    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'date'), getGitCommitDate());
    await buildComponents([...moduleRoots.keys()], { outDir, tests: !excludeTests });
    console.log(`[client] src → ${outDir} in ${Date.now() - start}ms`);
}

async function watch() {
    const root = process.cwd();
    console.log('Starting transpilation...');
    await rm(clientOutput, { recursive: true, force: true });
    await mkdir(clientOutput, { recursive: true });
    await watchClientSources(async (changes) => {
        const start = Date.now();
        try {
            if (changes.length) {
                console.log('Starting transpilation...');
                await applyIncrementalClientChanges(
                    root,
                    clientOutput,
                    changes.map((file) => path.relative(root, file).split(path.sep).join('/'))
                );
            } else {
                await buildComponents([...moduleRoots.keys()], { outDir: clientOutput, tests: true });
            }
            console.log(`Finished transpilation with 0 errors after ${Date.now() - start} ms`);
        } catch (error) {
            console.log(`Finished transpilation with 1 errors after ${Date.now() - start} ms`);
            throw error;
        }
    });
}

if (import.meta.main) {
    const { values } = parseArgs({ options: { watch: { type: 'boolean' }, 'exclude-tests': { type: 'boolean' } } });
    if (values.watch) {
        await watch();
    } else {
        await transpileClient(clientOutput, values['exclude-tests']);
    }
}
