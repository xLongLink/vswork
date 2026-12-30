/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { mkdir, mkdtempDisposable, rm } from 'node:fs/promises';
import path from 'node:path';

import { linkModules, runtimePath, workspaceDependencies } from './layout.ts';
import { copyFile, mapWithConcurrency, MAX_CONCURRENT_FILE_OPERATIONS, transpileFiles } from './transpile.ts';

const root = path.resolve(import.meta.dirname, '../..');

function fingerprint(files: string[]) {
    const hash = new Bun.SHA256();
    for (const file of files.sort()) {
        const data = readFileSync(file);
        hash.update(JSON.stringify([file, data.length])).update(data);
    }
    return hash.digest('hex');
}

function outputFingerprint(dist: string) {
    return fingerprint([...new Bun.Glob('**/*').scanSync({ cwd: dist, absolute: true, dot: true })]);
}

export async function buildComponents(component: string, outDir?: string, bundle = false) {
    const recipe =
        Bun.version +
        fingerprint([
            import.meta.path,
            path.join(import.meta.dirname, 'layout.ts'),
            path.join(import.meta.dirname, 'transpile.ts'),
            path.join(root, 'build/config/tsconfig.json'),
            path.join(root, 'build/config/tsconfig.base.json')
        ]);
    for (const name of workspaceDependencies(root, component)) {
        const files = globSync(`${name}/src/**/*`, { cwd: root, withFileTypes: true, exclude: ['**/node_modules/**'] })
            .filter(
                (entry) =>
                    entry.isFile() ||
                    (entry.isSymbolicLink() && statSync(path.join(entry.parentPath, entry.name)).isFile())
            )
            .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
        const dist = path.join(root, name, 'dist');
        const stamp = path.join(root, '.build/components', `${name}.sha`);
        const input = recipe + fingerprint(files.map((file) => path.join(root, file)));
        const saved = existsSync(stamp) ? readFileSync(stamp, 'utf8') : '';
        const destination = (file: string) => path.join(dist, runtimePath(file));
        const isSource = (file: string) => file.endsWith('.ts') && !file.endsWith('.d.ts');
        if (!saved.startsWith(input) || !existsSync(dist) || saved !== input + outputFingerprint(dist)) {
            await rm(dist, { recursive: true, force: true });
            await mapWithConcurrency(files, MAX_CONCURRENT_FILE_OPERATIONS, async (file) => {
                const source = path.join(root, file);
                if (isSource(file)) {
                    // Localization needs linked TypeScript before Bun strips types and decorators.
                    await Bun.write(destination(file), linkModules(file, await Bun.file(source).text()));
                } else {
                    await copyFile(source, destination(file));
                }
            });
            await transpileFiles(
                root,
                destination,
                files.filter(isSource).map((file) => path.join(root, file))
            );
            await Bun.write(stamp, input + outputFingerprint(dist));
        }
        if (outDir) {
            await mapWithConcurrency(files, MAX_CONCURRENT_FILE_OPERATIONS, async (file) => {
                const entry = !bundle && isSource(file) ? file.slice(0, -3) + '.js' : file;
                await copyFile(destination(entry), path.resolve(root, outDir, runtimePath(entry)));
            });
        }
    }
}

export async function assembleBundle(target: 'web' | 'monaco') {
    const tmp = path.join(root, '.build/tmp');
    await mkdir(tmp, { recursive: true });
    const stage = await mkdtempDisposable(path.join(tmp, `${target}-`));
    try {
        await Bun.write(
            path.join(stage.path, 'tsconfig.json'),
            JSON.stringify({ extends: '../../../build/config/tsconfig.json' })
        );
        await buildComponents(target === 'web' ? 'workbench' : 'editor', stage.path, true);
        return stage;
    } catch (error) {
        await stage.remove();
        throw error;
    }
}
