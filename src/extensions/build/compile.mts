/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { statSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import ts from 'typescript';

import { BuildLifecycle } from '../../../build/lib/buildEvents.ts';
import log from '../../../build/lib/log.ts';
import { copyCodicons } from '../../../build/lib/prepareClient.ts';
import { readTsConfig } from '../../../build/lib/tsconfigUtils.ts';
import { runTypeScript } from '../../../build/lib/typescript.ts';
import { watchBuild } from '../../../build/lib/watchBuild.ts';
import { buildExtensionMedia } from './extensionMedia.mts';
import { extensionNames, extensionProjectName, extensionProjects } from './extensionProjects.mts';

const lifecycle = new BuildLifecycle(
    () => log('Starting compilation'),
    () => log('Finished compilation')
);

const typescript = /\.[cm]?ts$/;
const scanner = new Bun.Transpiler({ loader: 'ts', deadCodeElimination: false });
const possibleImport = /\bimport\s*(?:\(|\/)/;
type BuildMode = 'transpile' | 'compile' | 'watch';

function hasDynamicImport(file: string): boolean {
    const source = ts.sys.readFile(file);
    if (!source || !possibleImport.test(source)) {
        return false;
    }
    try {
        if (scanner.scanImports(source).some((entry) => entry.kind === 'dynamic-import')) {
            return true;
        }
        // scanImports omits computed paths. Strip types before distinguishing calls from strings and methods.
        if (!possibleImport.test(scanner.transformSync(source))) {
            return false;
        }
    } catch {
        // Leave syntax diagnostics to the project compiler so they include the source filename.
    }
    function visit(node: ts.Node): boolean | undefined {
        return (
            (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) ||
            ts.forEachChild(node, visit)
        );
    }
    return !!visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest));
}

function bundleFormat(options: ts.CompilerOptions, files: string[]) {
    if (options.declaration || options.composite || !files.every((file) => file.endsWith('.ts'))) {
        return undefined;
    }
    if (options.module === ts.ModuleKind.ESNext) {
        return 'esm';
    }
    if (options.module === ts.ModuleKind.CommonJS) {
        // Classic CommonJS needs TypeScript to lower dynamic imports to lazy require calls.
        return files.some(hasDynamicImport) ? undefined : 'cjs';
    }
    if (
        options.module !== ts.ModuleKind.Node16 &&
        options.module !== ts.ModuleKind.NodeNext &&
        options.module !== ts.ModuleKind.Preserve
    ) {
        return undefined;
    }
    // The extension host loads emitted files according to the nearest package.json, even with bundler resolution.
    const formats = new Set(
        files.map((file) =>
            ts.getImpliedNodeFormatForFile(file, undefined, ts.sys, {
                moduleResolution: ts.ModuleResolutionKind.Node16
            })
        )
    );
    if (formats.size !== 1) {
        return undefined;
    }
    return formats.has(ts.ModuleKind.CommonJS) ? 'cjs' : formats.has(ts.ModuleKind.ESNext) ? 'esm' : undefined;
}

async function emit(config: ts.ParsedCommandLine, project: string, out: string, mode: BuildMode) {
    const check = mode !== 'transpile';
    if (mode === 'watch') {
        config = readTsConfig(project);
    }
    const files = config.fileNames.filter(
        (file) => typescript.test(file) && !/\.d\.[cm]?ts$/.test(file) && !file.includes('/node_modules/')
    );
    const { rootDir } = config.options;
    const format = bundleFormat(config.options, files);
    if (format && rootDir) {
        if (check) {
            await runTypeScript(project, 'extensions');
        }
        if (files.length) {
            await Bun.build({
                root: rootDir,
                outdir: out,
                entrypoints: files,
                tsconfig: project,
                target: 'node',
                format,
                banner: format === 'cjs' ? `'use strict';` : undefined,
                // Bun otherwise embeds the absolute source path in the generated module.
                define:
                    format === 'cjs'
                        ? { __dirname: 'module.path', __filename: 'module.filename' }
                        : { __dirname: 'import.meta.dirname', __filename: 'import.meta.filename' },
                external: ['*'],
                sourcemap: check ? 'linked' : 'inline'
            });
        }
        return;
    }
    return runTypeScript(project, 'extensions', { emit: check ? 'compile' : 'transpile', outDir: out });
}

export async function buildExtension(project: string, mode: BuildMode): Promise<void> {
    const config = readTsConfig(project, { sourceMap: true, inlineSources: false });
    const base = path.dirname(project);
    const source = path.join(base, 'src');
    const out = config.options.outDir ?? path.join(base, 'out');
    await fs.rm(out, { recursive: true, force: true, maxRetries: 5 });
    await fs.rm(project.replace(/\.json$/, '.tsbuildinfo'), { force: true });

    const resources = () =>
        fs.cp(source, out, { recursive: true, dereference: true, filter: (file) => !typescript.test(file) });
    if (mode !== 'watch') {
        await resources();
        return emit(config, project, out, mode);
    }

    return watchBuild(source, async (changes) => {
        const finish = lifecycle.start();
        try {
            if (!changes.length) {
                await resources();
            }
            for (const file of changes) {
                const relative = path.relative(source, file);
                if (!relative || relative.startsWith('..' + path.sep) || typescript.test(relative)) {
                    continue;
                }
                const target = path.join(out, relative);
                if (!statSync(file, { throwIfNoEntry: false })) {
                    await fs.rm(target, { recursive: true, force: true });
                } else {
                    await fs.mkdir(path.dirname(target), { recursive: true });
                    await fs.copyFile(file, target);
                }
            }
            await emit(config, project, out, mode);
            finish();
        } catch (error) {
            finish(true);
            throw error;
        }
    });
}

export async function buildExtensions(mode: BuildMode, names: string[] = []) {
    const host = names[0] === '--check-extensions';
    const owners = host || names[0] === '--extensions' ? new Set(names[1]?.split(',')) : undefined;
    if (owners) {
        if (!owners.size || names.length !== 2) throw new Error('Expected comma-separated extension names');
        for (const name of owners) {
            if (!extensionNames.has(name)) throw new Error(`Unknown extension: ${name}`);
        }
    }
    const projects = owners
        ? extensionProjects.filter((project) => host || owners.has(project.split('/')[2]))
        : names.length
          ? [...new Set(names)].map((name) => {
                const project = extensionProjects.find((file) => extensionProjectName(file) === name);
                if (!project) {
                    throw new Error(`Unknown extension project: ${name}`);
                }
                return project;
            })
          : extensionProjects;
    await Promise.all([
        (!names.length || owners) && buildExtensionMedia(mode === 'watch', undefined, owners, host),
        ...projects.map((project) => {
            // Built-ins outside the selected suites can activate when the test host starts.
            const emitOnly = host && !owners?.has(project.split('/')[2]);
            return buildExtension(path.resolve(project), emitOnly ? 'transpile' : mode);
        })
    ]);
}

if (import.meta.main) {
    const mode = process.argv[2];
    if (mode !== 'transpile' && mode !== 'watch' && mode !== 'compile') {
        throw new Error('Expected transpile, watch or compile');
    }
    if (mode === 'compile') {
        copyCodicons();
    }
    buildExtensions(mode, process.argv.slice(3)).catch((error) => {
        console.error(error);
        process.exit(1);
    });
}
