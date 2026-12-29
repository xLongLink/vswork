/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

import product from '../../product.json' with { type: 'json' };
import { isJsonObject } from '../../src/extensions/build/json.mts';
import { mobileDirectory } from '../../src/sessions/build/mobile.ts';
import type { BuildTarget } from './targets.ts';

const REPO_ROOT = path.dirname(path.dirname(import.meta.dirname));

/**
 * Scan for built-in extensions in the given directory.
 * Returns an array of extension entries for the builtinExtensionsScannerService.
 */
async function scanBuiltinExtensions(extensionsRoot: string, required = false) {
    const { isWebExtension } = await import('../../src/extensions/build/extensions.mts');
    const extensionsPath = path.join(REPO_ROOT, extensionsRoot);

    if (!fs.existsSync(extensionsPath)) {
        if (required) {
            throw new Error(`Missing local extension sources: ${extensionsPath}`);
        }
        return [];
    }

    const scannedExtensions = [];
    for (const extensionFolder of fs.readdirSync(extensionsPath).sort()) {
        const packageJSONPath = path.join(extensionsPath, extensionFolder, 'package.json');
        if (!fs.existsSync(packageJSONPath)) {
            continue;
        }
        try {
            const packageJSON: unknown = JSON.parse(fs.readFileSync(packageJSONPath, 'utf8'));
            if (!isJsonObject(packageJSON) || !isWebExtension(packageJSON)) {
                continue;
            }
            const children = fs.readdirSync(path.join(extensionsPath, extensionFolder)).sort();
            const packageNLSPath = children.find((child) => child === 'package.nls.json');
            const packageNLS: unknown = packageNLSPath
                ? JSON.parse(fs.readFileSync(path.join(extensionsPath, extensionFolder, packageNLSPath), 'utf8'))
                : undefined;
            const readme = children.find((child) => /^readme(\.txt|\.md|)$/i.test(child));
            const changelog = children.find((child) => /^changelog(\.txt|\.md|)$/i.test(child));

            scannedExtensions.push({
                extensionPath: extensionFolder,
                packageJSON,
                packageNLS,
                readmePath: readme ? path.join(extensionFolder, readme) : undefined,
                changelogPath: changelog ? path.join(extensionFolder, changelog) : undefined
            });
        } catch (e) {
            if (required) {
                throw new Error(`Unable to scan local extension ${extensionFolder}`, { cause: e });
            }
            // Skip invalid extensions
        }
    }

    return scannedExtensions;
}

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
                        if (target === 'web' || target === 'server-web' || target === 'mobile') {
                            const extensionsRoot =
                                target === 'mobile'
                                    ? `${mobileDirectory}/extensions`
                                    : target === 'server-web'
                                      ? '.build/extensions'
                                      : '.build/web/extensions';
                            const builtinExtensions = JSON.stringify(
                                await scanBuiltinExtensions(extensionsRoot, target === 'mobile')
                            );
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
