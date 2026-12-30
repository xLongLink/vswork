/* SPDX-License-Identifier: MIT */

import { existsSync, globSync } from 'node:fs';
import { cp, rm } from 'node:fs/promises';
import path from 'node:path';

import { copyCodicons } from '@vswork/core/build/codicons.ts';
import { runTypeScript } from '@vswork/core/build/typescript.ts';
import { watchBuild } from '@vswork/core/build/watchBuild.ts';

import { BuildLifecycle } from './buildEvents.mts';
import { buildExtensionMedia } from './extensionMedia.mts';

const root = path.resolve(import.meta.dirname, '..');
const lifecycle = new BuildLifecycle();
const [mode, ...names] = process.argv.slice(2);
const projects = new Map<string, string>();
for (const config of globSync(['*/tsconfig.json', '*/{client,server,web}/tsconfig.json'], {
    cwd: root, exclude: ['node_modules/**']
})) {
    const directory = path.dirname(config);
    if (existsSync(path.join(root, directory, 'src'))) {
        projects.set(directory.split(path.sep).join('-'), path.join(root, directory));
    }
}

async function build(directory: string) {
    const config = path.join(directory, 'tsconfig.json');
    if (mode === 'check') return runTypeScript(config, 'extensions');

    const src = path.join(directory, 'src');
    const out = path.join(directory, path.basename(directory) === 'web' ? '../../out' : 'out');
    const remove = (file: string) => rm(file, { recursive: true, force: true, maxRetries: 5 });
    await remove(out);
    await remove(path.join(directory, 'tsconfig.tsbuildinfo'));
    if (mode === 'clean') return remove(path.join(directory, 'dist'));

    const resource = (file: string) => !/\.[cm]?ts$/.test(file);
    async function compile(changes: string[]) {
        const finish = lifecycle.start();
        try {
            if (!changes.length) {
                await cp(src, out, { recursive: true, dereference: true, filter: resource });
            }
            for (const file of changes.filter(resource)) {
                const target = path.join(out, path.relative(src, file));
                if (existsSync(file)) await cp(file, target, { recursive: true, dereference: true, filter: resource });
                else await remove(target);
            }
            await runTypeScript(config, 'extensions', { emit: 'compile' });
            finish();
        } catch (error) {
            finish(true);
            throw error;
        }
    }
    return mode === 'watch' ? watchBuild(src, compile) : compile([]);
}

if (!['compile', 'watch', 'check', 'clean'].includes(mode)) throw new Error(`Unknown extension command: ${mode}`);
const selected = names.length ? [...new Set(names)].map(name => {
    const project = projects.get(name);
    if (!project) throw new Error(`Unknown extension project: ${name}`);
    return project;
}) : [...projects.values()];
if (mode === 'compile') copyCodicons(path.dirname(root));
await Promise.all([
    ...selected.map(build),
    !names.length && (mode === 'compile' || mode === 'watch') && buildExtensionMedia(mode === 'watch')
]);
