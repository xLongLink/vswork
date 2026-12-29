/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { globSync } from 'node:fs';
import path from 'path';

import { spawn } from 'bun';

import log, { style } from '../../../build/lib/log.ts';
import { runTypeScript } from '../../../build/lib/typescript.ts';
import { watchBuild } from '../../../build/lib/watchBuild.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const extensionsPath = path.resolve(import.meta.dirname, '..');

export function getBuildRootsForExtension(extensionPath: string): string[] {
    if (
        ['css-language-features', 'html-language-features', 'json-language-features'].includes(
            path.basename(extensionPath)
        )
    ) {
        return [path.join(extensionPath, 'client'), path.join(extensionPath, 'server')];
    }
    return [extensionPath];
}

export async function buildWebExtensions(watch: boolean) {
    const scripts = globSync('**/esbuild.browser.mts', { cwd: extensionsPath, exclude: ['**/node_modules/**'] })
        .sort()
        .map((file) => ({ script: path.join(extensionsPath, file) }));
    const roots = scripts.flatMap(({ script }) => getBuildRootsForExtension(path.dirname(script)));
    await Promise.all([
        bundleExtensions('packaging web extension', watch, scripts),
        ...roots.map((dir) => runTypeScript(path.join(dir, 'tsconfig.browser.json'), 'typechecking extension'))
    ]);
}

if (import.meta.main) {
    buildWebExtensions(process.argv.includes('--watch')).catch((error) => {
        console.error(error);
        process.exit(1);
    });
}

export async function bundleExtensions(
    taskName: string,
    isWatch: boolean,
    scripts: { script: string; outputRoot?: string; cwd?: string }[]
): Promise<void> {
    let slowest = '';
    let elapsed = -1;
    const tasks = scripts.map(async ({ script, outputRoot, cwd }) => {
        const start = Date.now();
        const args = [process.execPath, script];
        if (isWatch) {
            args.push('--watch');
        }
        if (outputRoot) {
            args.push('--outputRoot', outputRoot);
        }
        const proc = spawn(args, { cwd, stderr: 'inherit' });
        for await (const text of proc.stdout.pipeThrough(new TextDecoderStream())) {
            log(`${style('green', taskName)}: ${text}`);
        }
        const code = await proc.exited;
        if (code !== 0) {
            throw new Error(`${script} exited with code ${code}`);
        }
        const duration = Date.now() - start;
        if (duration > elapsed) {
            elapsed = duration;
            slowest = path.relative(root, script);
        }
    });

    await Promise.all(tasks);
    if (scripts.length === 1) {
        log(`${taskName}: ${slowest} (${elapsed}ms)`);
    } else if (slowest) {
        log(`${taskName}: ${scripts.length} scripts, slowest: ${slowest} (${elapsed}ms)`);
    }
}

const mediaScripts: { script: string; tsconfig: string }[] = [
    { script: 'ipynb/esbuild.notebook.mts', tsconfig: 'ipynb/notebook-src/tsconfig.json' },
    {
        script: 'markdown-language-features/esbuild.notebook.mts',
        tsconfig: 'markdown-language-features/notebook/tsconfig.json'
    },
    {
        script: 'markdown-language-features/esbuild.webview.mts',
        tsconfig: 'markdown-language-features/preview-src/tsconfig.json'
    },
    {
        script: 'markdown-language-features/esbuild.markdownEditor.mts',
        tsconfig: 'markdown-language-features/markdown-editor-src/tsconfig.json'
    },
    { script: 'markdown-math/esbuild.notebook.mts', tsconfig: 'markdown-math/notebook/tsconfig.json' },
    {
        script: 'mermaid-markdown-features/esbuild.webview.mts',
        tsconfig: 'mermaid-markdown-features/preview-src/tsconfig.json'
    },
    { script: 'notebook-renderers/esbuild.notebook.mts', tsconfig: 'notebook-renderers/tsconfig.json' },
    { script: 'pdf-preview/esbuild.webview.mts', tsconfig: 'pdf-preview/preview-src/tsconfig.json' },
    { script: 'simple-browser/esbuild.webview.mts', tsconfig: 'simple-browser/preview-src/tsconfig.json' }
];

export function buildExtensionMedia(
    isWatch: boolean,
    outputRoot?: string,
    extensions?: ReadonlySet<string>,
    bundleAll = false
): Promise<void> {
    const scripts = mediaScripts.filter(({ script }) => !extensions || extensions.has(script.split('/')[0]));
    const bundleTask = bundleExtensions(
        'extension media',
        isWatch,
        (bundleAll ? mediaScripts : scripts).map(({ script }) => ({
            script: path.join(extensionsPath, script),
            outputRoot: outputRoot ? path.join(root, outputRoot, path.dirname(script)) : undefined
        }))
    );

    const typeCheckTasks = scripts.map(({ tsconfig }) => {
        const tsconfigPath = path.join(extensionsPath, tsconfig);
        const check = () => runTypeScript(tsconfigPath, 'typechecking extension media', { quiet: !isWatch });
        if (!isWatch) {
            return check();
        } else {
            return watchBuild(
                path.dirname(tsconfigPath),
                check,
                (file) =>
                    file === tsconfigPath ||
                    (/\.tsx?$/.test(file) &&
                        !/[\\/](node_modules|out|dist)[\\/]/.test(path.relative(path.dirname(tsconfigPath), file)))
            );
        }
    });

    return Promise.all([bundleTask, ...typeCheckTasks]).then(() => undefined);
}
