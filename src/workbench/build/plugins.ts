/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

import product from '../../../product.json' with { type: 'json' };
import type { BuildTarget } from './targets.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

export function inlineMinimistPlugin(): Bun.BunPlugin {
    return {
        name: 'inline-minimist',
        setup(build) {
            build.onResolve({ filter: /^minimist$/ }, () => ({
                path: path.join(REPO_ROOT, 'node_modules/minimist/index.js'),
                external: false
            }));
        }
    };
}

/**
 * Inject build-time configuration before bundling strips the placeholder comments.
 */
export function fileContentMapperPlugin(
    target: BuildTarget,
    version: string,
    commit: string | undefined,
    date: string
) {
    // Cache the replacement strings (computed once)
    let productConfigReplacement: string | undefined;
    let builtinExtensionsReplacement: string | undefined;

    return {
        name: 'file-content-mapper',
        setup(build: Bun.PluginBuilder) {
            build.onLoad({ filter: /\.ts$/ }, async (args: { path: string }) => {
                // Skip .d.ts files
                if (args.path.endsWith('.d.ts')) {
                    return undefined;
                }

                let contents = await fs.promises.readFile(args.path, 'utf-8');
                let modified = false;

                // Inject product configuration
                if (contents.includes('/*BUILD->INSERT_PRODUCT_CONFIGURATION*/')) {
                    if (productConfigReplacement === undefined) {
                        // For server-web, remove webEndpointUrlTemplate
                        const productForTarget =
                            target === 'server-web' ? { ...product, webEndpointUrlTemplate: undefined } : product;
                        const productConfiguration = JSON.stringify({ ...productForTarget, version, commit, date });
                        // Remove the outer braces since the placeholder is inside an object literal
                        productConfigReplacement = productConfiguration.substring(1, productConfiguration.length - 1);
                    }
                    contents = contents.replace(
                        '/*BUILD->INSERT_PRODUCT_CONFIGURATION*/',
                        () => productConfigReplacement!
                    );
                    modified = true;
                }

                // Inject built-in extensions list
                if (contents.includes('/*BUILD->INSERT_BUILTIN_EXTENSIONS*/')) {
                    if (builtinExtensionsReplacement === undefined) {
                        if (target === 'web' || target === 'server-web') {
                            const extensionsRoot =
                                target === 'server-web' ? '.build/extensions' : '.build/web/extensions';
                            const { scanBuiltinExtensions } = await import('vscode-extensions/build/extensions.mts');
                            const builtinExtensions = JSON.stringify(scanBuiltinExtensions(extensionsRoot));
                            // Remove the outer brackets since the placeholder is inside an array literal
                            builtinExtensionsReplacement = builtinExtensions.substring(1, builtinExtensions.length - 1);
                        } else {
                            // Native targets never consume the web-only bundled extension list.
                            builtinExtensionsReplacement = '';
                        }
                    }
                    contents = contents.replace(
                        '/*BUILD->INSERT_BUILTIN_EXTENSIONS*/',
                        () => builtinExtensionsReplacement!
                    );
                    modified = true;
                }

                if (modified) {
                    return { contents, loader: 'ts' as const };
                }

                return undefined;
            });
        }
    };
}
