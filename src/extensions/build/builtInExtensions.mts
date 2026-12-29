/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import { createHash } from 'node:crypto';
import os from 'os';
import path from 'path';

import { type Entry, fromBuffer } from 'yauzl';

import { fetchGithub, fetchUrl } from '../../../build/lib/fetch.ts';
import buildLog, { style } from '../../../build/lib/log.ts';
import product from '../../../product.json' with { type: 'json' };
import { getCurrentExtensionTarget, getPlatformSpecificAssetName } from './extensionTarget.mts';
import { isJsonObject } from './json.mts';

export interface IExtensionDefinition {
    name: string;
    version: string;
    sha256: string;
    repo: string;
    platforms?: string[];
    vsix?: string;
    /**
     * Per-target checksums for a platform-specific extension published to a GitHub release.
     * Keyed by marketplace target platform (e.g. `win32-x64`, `linux-armhf`, `alpine-x64`).
     * The matching release asset is resolved by convention as `<name>-<osAlias>-<arch>.vsix`.
     */
    platformSpecific?: { [target: string]: string };
    metadata: {
        id: string;
        publisherId: { publisherId: string; publisherName: string; displayName: string; flags: string };
        publisherDisplayName: string;
    };
}

const root = path.resolve(import.meta.dirname, '../../..');
const productExtensions: {
    builtInExtensions?: IExtensionDefinition[];
    webBuiltInExtensions?: IExtensionDefinition[];
    extensionsGallery?: { serviceUrl?: string };
} = product;
export const builtInExtensions = productExtensions.builtInExtensions || [];
export const webBuiltInExtensions = productExtensions.webBuiltInExtensions || [];
const controlFilePath = path.join(os.homedir(), '.vscode-oss-dev', 'extensions', 'control.json');
const ENABLE_LOGGING = !process.env['VSCODE_BUILD_BUILTIN_EXTENSIONS_SILENCE_PLEASE'];

function log(...messages: string[]): void {
    if (ENABLE_LOGGING) {
        buildLog(...messages);
    }
}

function isUpToDate(destination: string, version: string): boolean {
    const packagePath = path.join(destination, 'package.json');

    if (!fs.existsSync(packagePath)) {
        return false;
    }

    const packageContents = fs.readFileSync(packagePath, { encoding: 'utf8' });

    try {
        const manifest: unknown = JSON.parse(packageContents);
        return isJsonObject(manifest) && manifest.version === version;
    } catch {
        return false;
    }
}

const baseHeaders = {
    'X-Market-Client-Id': 'VSCode Build',
    'User-Agent': 'VSCode Build',
    'X-Market-User-Id': '291C1CD0-051A-4123-9B4B-30D60EF52EE2'
};

async function downloadExtension(extension: IExtensionDefinition) {
    const { name, version, sha256, repo } = extension;
    if (extension.vsix) {
        const contents = await fs.promises.readFile(path.resolve(root, extension.vsix));
        if (createHash('sha256').update(contents).digest('hex') !== sha256) {
            throw new Error(`Checksum mismatch for ${extension.vsix}`);
        }
        return contents;
    }
    const serviceUrl = productExtensions.extensionsGallery?.serviceUrl;
    if (!extension.platformSpecific && serviceUrl) {
        const [publisher, id] = name.split('.');
        return fetchUrl(`${serviceUrl}/publishers/${publisher}/vsextensions/${id}/${version}/vspackage`, {
            headers: baseHeaders,
            checksumSha256: sha256
        });
    }
    const asset = extension.platformSpecific ? resolvePlatformSpecificAsset(extension) : undefined;
    if (extension.platformSpecific && !asset) {
        return undefined;
    }
    return fetchGithub(new URL(repo).pathname, {
        version,
        name: asset ? asset.assetName : (name) => name.endsWith('.vsix'),
        checksumSha256: asset?.sha256 ?? sha256
    });
}

function resolvePlatformSpecificAsset(
    extension: IExtensionDefinition
): { assetName: string; sha256: string } | undefined {
    const target = getCurrentExtensionTarget();
    if (!target) {
        // Unsupported build platform (e.g. FreeBSD): no platform-specific asset can apply, so skip
        // this extension gracefully instead of failing the whole build.
        log(
            style('yellow', '[skip]'),
            `${extension.name}: no platform-specific asset for unsupported platform '${process.platform}-${process.env['VSCODE_ARCH'] ?? process.arch}'`
        );
        return undefined;
    }

    const sha256 = extension.platformSpecific![target];
    if (!sha256) {
        // The extension declares platform-specific assets but is missing one for this known target.
        // This is a configuration error, so fail loudly.
        throw new Error(
            `Built-in extension '${extension.name}' is platform-specific but has no asset for target '${target}'. Available targets: [${Object.keys(extension.platformSpecific!).join(',')}]`
        );
    }

    return { assetName: getPlatformSpecificAssetName(extension.name, target), sha256 };
}

// Bun.Archive.files() omits symlinks. Reject them before extracting any VSIX entries.
function validateVsix(contents: Buffer, name: string): Promise<void> {
    return new Promise((resolve, reject) => {
        fromBuffer(contents, { lazyEntries: true }, (error, zip) => {
            if (error) {
                reject(error);
                return;
            }
            zip.on('error', reject);
            zip.on('end', resolve);
            zip.on('entry', (entry: Entry) => {
                if (((entry.externalFileAttributes >>> 16) & fs.constants.S_IFMT) === fs.constants.S_IFLNK) {
                    zip.close();
                    reject(new Error(`Unexpected symlink in ${name}: ${entry.fileName}`));
                    return;
                }
                zip.readEntry();
            });
            zip.readEntry();
        });
    });
}

export async function ensureBuiltInExtension(
    extension: IExtensionDefinition,
    parent = path.join(root, '.build', 'builtInExtensions')
): Promise<string | undefined> {
    if (!/^[\w-]+\.[\w-]+$/.test(extension.name)) {
        throw new Error(`Invalid built-in extension name: ${extension.name}`);
    }
    const destination = path.join(parent, extension.name);
    if (isUpToDate(destination, extension.version)) {
        return destination;
    }
    log('Downloading extension:', extension.name, extension.version);
    const contents = await downloadExtension(extension);
    if (!contents) {
        return undefined;
    }
    await validateVsix(contents, extension.name);
    await fs.promises.mkdir(parent, { recursive: true });
    const temp = await fs.promises.mkdtemp(path.join(parent, '.vsix-'));
    try {
        await new Bun.Archive(contents).extract(temp, { glob: 'extension/**' });
        const source = path.join(temp, 'extension');
        const manifest = path.join(source, 'package.json');
        const data: unknown = JSON.parse(await fs.promises.readFile(manifest, 'utf8'));
        if (!isJsonObject(data)) {
            throw new Error(`Invalid extension manifest: ${manifest}`);
        }
        if (data.version !== extension.version) {
            throw new Error(`Unexpected version for ${extension.name}: ${String(data.version)}`);
        }
        data.__metadata = extension.metadata;
        await fs.promises.writeFile(manifest, JSON.stringify(data, null, 2));
        await fs.promises.rm(destination, { recursive: true, force: true, maxRetries: 3 });
        await fs.promises.rename(source, destination);
        return destination;
    } finally {
        await fs.promises.rm(temp, { recursive: true, force: true });
    }
}

async function syncExtension(extension: IExtensionDefinition, controlState: string): Promise<void> {
    if (extension.platforms) {
        const platforms = new Set(extension.platforms);

        if (!platforms.has(process.platform)) {
            log(
                style('gray', '[skip]'),
                `${extension.name}@${extension.version}: Platform '${process.platform}' not supported: [${extension.platforms.join(',')}]`,
                style('green', '✔︎')
            );
            return;
        }
    }

    switch (controlState) {
        case 'disabled':
            log(style('blue', '[disabled]'), style('gray', extension.name));
            return;

        case 'marketplace':
            await ensureBuiltInExtension(extension);
            return;

        default:
            if (!fs.existsSync(controlState)) {
                log(
                    style(
                        'red',
                        `Error: Built-in extension '${extension.name}' is configured to run from '${controlState}' but that path does not exist.`
                    )
                );
                return;
            } else if (!fs.existsSync(path.join(controlState, 'package.json'))) {
                log(
                    style(
                        'red',
                        `Error: Built-in extension '${extension.name}' is configured to run from '${controlState}' but there is no 'package.json' file in that directory.`
                    )
                );
                return;
            }

            log(style('blue', '[local]'), `${extension.name}: ${style('cyan', controlState)}`, style('green', '✔︎'));
            break;
    }
}

type IControlFile = Record<string, unknown>;

function readControlFile(): IControlFile {
    try {
        const control: unknown = JSON.parse(fs.readFileSync(controlFilePath, 'utf8'));
        return isJsonObject(control) ? control : {};
    } catch {
        return {};
    }
}

function writeControlFile(control: IControlFile): void {
    fs.mkdirSync(path.dirname(controlFilePath), { recursive: true });
    fs.writeFileSync(controlFilePath, JSON.stringify(control, null, 2));
}

export async function getBuiltInExtensions(): Promise<void> {
    log('Synchronizing built-in extensions...');

    const control = readControlFile();
    const tasks: Promise<void>[] = [];

    for (const extension of [...builtInExtensions, ...webBuiltInExtensions]) {
        const controlState = control[extension.name] || 'marketplace';
        if (typeof controlState !== 'string') {
            throw new Error(`Invalid control state for ${extension.name}`);
        }
        control[extension.name] = controlState;

        tasks.push(syncExtension(extension, controlState));
    }

    writeControlFile(control);

    await Promise.all(tasks);
}

if (import.meta.main) {
    getBuiltInExtensions()
        .then(() => process.exit(0))
        .catch((err) => {
            console.error(err);
            process.exit(1);
        });
}
