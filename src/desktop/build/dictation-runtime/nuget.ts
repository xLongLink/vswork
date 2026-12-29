/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Fetches the Foundry Local native dependencies (onnxruntime +
 * onnxruntime-genai) from NuGet for an EXPLICIT RID, so a single
 * build agent can assemble a tarball for any target regardless of its own
 * `process.platform`/`process.arch`.
 *
 * This is a deliberate re-implementation of the download/extract loop in
 * `foundry-local-sdk`'s `script/install-utils.cjs`, whose `runInstall` derives
 * the RID from the RUNNING host (`os.platform()`/`os.arch()`) at module load and
 * exposes no override. VS Code's ARM64 desktop builds run on x64 pools, so the
 * host-locked installer can never produce the `linux-arm64`/`win32-arm64`
 * tarballs; extracting `runtimes/<rid>/native/*` from the same `.nupkg` files
 * for an explicit RID is host-independent and fixes that.
 *
 * Only the "standard" artifact set is supported (the two packages selected by
 * `package.ts`); the SDK installer's WinML override / `includeFiles` /
 * `removeFiles` paths are intentionally not ported.
 * Both complete `.nupkg` files must match the reviewed NuGet.org SHA-512 pins
 * before opening them as ZIP archives.
 */

import { createHash } from 'crypto';
import * as fs from 'fs';
import * as https from 'https';
import { createRequire } from 'module';
import * as os from 'os';
import * as path from 'path';

import { resolveSdkPackageRoot } from './common.ts';

const SCRIPT = 'nuget.ts';
const MAX_DOWNLOAD_ATTEMPTS = 5;
const INITIAL_RETRY_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 30_000;

interface ZipEntry {
    readonly entryName: string;
    readonly name: string;
}

interface ZipArchive {
    getEntries(): unknown;
    extractEntryTo(entry: ZipEntry, dir: string, maintainPath: boolean, overwrite: boolean): void;
}

function isZipArchive(value: unknown): value is ZipArchive {
    return (
        typeof value === 'object' &&
        value !== null &&
        'getEntries' in value &&
        typeof value.getEntries === 'function' &&
        'extractEntryTo' in value &&
        typeof value.extractEntryTo === 'function'
    );
}

/**
 * `adm-zip`, resolved through `foundry-local-sdk`'s own dependency tree (it is a
 * dependency of the SDK), so we don't add a new build dependency just to unzip
 * `.nupkg` archives.
 */
function loadAdmZip() {
    const fromSdk = createRequire(path.join(resolveSdkPackageRoot(), 'package.json'));
    const AdmZip: unknown = fromSdk('adm-zip');
    if (typeof AdmZip !== 'function') {
        throw new TypeError('Expected adm-zip to export a constructor');
    }
    return (file: string) => {
        const zip: unknown = Reflect.construct(AdmZip, [file]);
        if (!isZipArchive(zip)) {
            throw new TypeError('Invalid adm-zip archive');
        }
        return zip;
    };
}

/** The NuGet Runtime IDentifier for each supported runtime target. */
const RID_BY_TARGET: Readonly<Record<string, string>> = {
    'win32-x64': 'win-x64',
    'win32-arm64': 'win-arm64',
    'linux-x64': 'linux-x64',
    'linux-arm64': 'linux-arm64',
    'darwin-arm64': 'osx-arm64'
};

/** The shared-library file extension for a target's OS. */
function libExt(target: string): string {
    return target.startsWith('win32-') ? '.dll' : target.startsWith('darwin-') ? '.dylib' : '.so';
}

export interface INugetArtifact {
    readonly name: string;
    readonly version: string;
}

export interface IFoundryDependencyVersions {
    readonly onnxruntime: { readonly version: string };
    readonly 'onnxruntime-genai': { readonly version: string };
}

export function getStandardArtifacts(dependencies: IFoundryDependencyVersions): readonly INugetArtifact[] {
    return [
        { name: 'Microsoft.ML.OnnxRuntime', version: dependencies.onnxruntime.version },
        { name: 'Microsoft.ML.OnnxRuntimeGenAI.Foundry', version: dependencies['onnxruntime-genai'].version }
    ];
}

export function requiredDependencyLibraryNames(
    target: string,
    dependencies: IFoundryDependencyVersions
): readonly string[] {
    return [onnxRuntimeLibraryName(target, dependencies.onnxruntime.version), onnxRuntimeGenAiLibraryName(target)];
}

function packageKey(artifact: INugetArtifact): string {
    return `${artifact.name.toLowerCase()}/${artifact.version.toLowerCase()}`;
}

function readPinnedPackageHashes(artifacts: readonly INugetArtifact[]): Map<string, string> {
    // Review NuGet.org PackageHash values independently of the download response.
    const pins = new Map([
        [
            'microsoft.ml.onnxruntime/1.31.0',
            '27b6ab4e7fbb9eb59d67e3c5d9297d68d5b5fc16b90c2b75cb0677af99772caab38f7c3ca02ec297fb9a806dd7a758afb98258400312b9ec3479fffbe1fed70b'
        ],
        [
            'microsoft.ml.onnxruntimegenai.foundry/0.18.0',
            '43e63a7bff4fbbe02bf7731acdf02c64df6e2d08be6d3fc639ffa5e9ac6f73a5aa5e5f553adc0eb3b1304d83be8f7ebbf13220d77898d01873d94fbbe518370a'
        ]
    ]);
    const required = new Set(artifacts.map(packageKey));
    if (
        required.size !== artifacts.length ||
        pins.size !== required.size ||
        [...required].some((key) => !pins.has(key))
    ) {
        throw new Error(
            `[${SCRIPT}] NuGet SHA-512 pins for SDK dependencies must match exactly: ${[...required].join(', ')}.`
        );
    }
    return pins;
}

/** Verify a complete package against its reviewed SHA-512 before opening its ZIP. */
export async function verifyNugetPackageHash(
    nupkgPath: string,
    artifact: INugetArtifact,
    expectedSha512: string
): Promise<void> {
    const hash = createHash('sha512');
    const bytes: AsyncIterable<Buffer> = fs.createReadStream(nupkgPath);
    for await (const chunk of bytes) {
        hash.update(chunk);
    }
    if (hash.digest('hex') !== expectedSha512) {
        throw new Error(
            `[${SCRIPT}] SHA-512 mismatch for ${artifact.name} ${artifact.version}; refusing to extract unverified NuGet package bytes.`
        );
    }
}

function onnxRuntimeLibraryName(target: string, version: string): string {
    const isWin = target.startsWith('win32-');
    const isDarwin = target.startsWith('darwin-');
    return isWin
        ? 'onnxruntime.dll'
        : isDarwin
          ? `libonnxruntime.${version.split('.')[0]}.dylib`
          : 'libonnxruntime.so.1';
}

function onnxRuntimeGenAiLibraryName(target: string): string {
    return target.startsWith('win32-')
        ? 'onnxruntime-genai.dll'
        : target.startsWith('darwin-')
          ? 'libonnxruntime-genai.dylib'
          : 'libonnxruntime-genai.so';
}

export function normalizeOrtLibraryName(binDir: string, target: string, version: string): void {
    let unversioned: string;
    let versioned: string;
    if (target.startsWith('linux-')) {
        unversioned = path.join(binDir, 'libonnxruntime.so');
        versioned = path.join(binDir, 'libonnxruntime.so.1');
    } else if (target.startsWith('darwin-')) {
        unversioned = path.join(binDir, 'libonnxruntime.dylib');
        versioned = path.join(binDir, `libonnxruntime.${version.split('.')[0]}.dylib`);
    } else {
        return;
    }
    if (!fs.existsSync(versioned) && fs.existsSync(unversioned)) {
        fs.renameSync(unversioned, versioned);
    }
    if (target.startsWith('darwin-') && fs.existsSync(versioned) && !fs.existsSync(unversioned)) {
        fs.symlinkSync(path.basename(versioned), unversioned);
    }
}

/**
 * Download each `artifact` `.nupkg` for `target`'s RID and extract its native
 * shared libraries into `binDir`. Callers verify the resulting library set separately.
 */
export async function fetchDependencyLibraries(
    target: string,
    artifacts: readonly INugetArtifact[],
    binDir: string,
    download = downloadToFile
): Promise<void> {
    const rid = RID_BY_TARGET[target];
    if (!rid) {
        throw new Error(`[${SCRIPT}] No NuGet RID mapping for target '${target}'.`);
    }
    const pinnedHashes = readPinnedPackageHashes(artifacts);
    const ext = libExt(target);
    const openZip = loadAdmZip();
    fs.mkdirSync(binDir, { recursive: true });
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dictation-nuget-'));
    try {
        console.log(`[${SCRIPT}] Fetching native libraries for RID ${rid} (target ${target})...`);
        for (const artifact of artifacts) {
            const expectedSha512 = pinnedHashes.get(packageKey(artifact));
            if (!expectedSha512) {
                throw new Error(`[${SCRIPT}] Missing SHA-512 pin for ${artifact.name} ${artifact.version}.`);
            }
            const nameLower = artifact.name.toLowerCase();
            const verLower = artifact.version.toLowerCase();
            const downloadUrl = `https://api.nuget.org/v3-flatcontainer/${nameLower}/${verLower}/${nameLower}.${verLower}.nupkg`;

            const nupkgPath = path.join(tempDir, `${artifact.name}.${artifact.version}.nupkg`);
            console.log(`[${SCRIPT}]   Downloading ${artifact.name} ${artifact.version} from NuGet.org...`);
            await download(downloadUrl, nupkgPath);
            await verifyNugetPackageHash(nupkgPath, artifact, expectedSha512);

            const zip = openZip(nupkgPath);
            const entries = nativeEntriesForRid(zip, rid, ext);
            if (entries.length === 0) {
                console.warn(`[${SCRIPT}]   No files found for RID ${rid} in ${artifact.name}.`);
            }
            for (const entry of entries) {
                zip.extractEntryTo(entry, binDir, false, true);
                console.log(`[${SCRIPT}]     Extracted ${entry.name}`);
            }
        }
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
}

/**
 * The native shared-library entries in `zip` for `rid`: files ending in `ext`
 * that live under `runtimes/<rid>/native/` or directly under `runtimes/<rid>/`.
 */
function nativeEntriesForRid(zip: ZipArchive, rid: string, ext: string): ZipEntry[] {
    const nativePrefix = `runtimes/${rid}/native/`.toLowerCase();
    const runtimePrefix = `runtimes/${rid}/`.toLowerCase();
    const entries = zip.getEntries();
    if (!Array.isArray(entries)) {
        throw new TypeError('Expected an array of adm-zip entries');
    }
    return entries.filter((e: unknown): e is ZipEntry => {
        if (
            typeof e !== 'object' ||
            e === null ||
            !('entryName' in e) ||
            typeof e.entryName !== 'string' ||
            !('name' in e) ||
            typeof e.name !== 'string'
        ) {
            throw new TypeError('Invalid adm-zip entry');
        }
        const p = e.entryName.replace(/\\/g, '/').toLowerCase();
        if (!p.endsWith(ext.toLowerCase())) {
            return false;
        }
        if (p.startsWith(nativePrefix)) {
            return true;
        }
        if (p.startsWith(runtimePrefix)) {
            const rest = p.slice(runtimePrefix.length);
            return rest.length > 0 && !rest.includes('/');
        }
        return false;
    });
}

/** GET `url` following redirects, streaming the response body into `dest`. */
function downloadToFile(url: string, dest: string): Promise<void> {
    return followRedirects(
        url,
        (res) =>
            new Promise<void>((resolve, reject) => {
                const file = fs.createWriteStream(dest);
                res.pipe(file);
                file.on('finish', () => file.close((err) => (err ? reject(err) : resolve())));
                file.on('error', (err) => {
                    fs.rmSync(dest, { force: true });
                    reject(err);
                });
                res.on('error', reject);
            })
    );
}

function isRetryableStatus(status: number): boolean {
    return status === 408 || status === 429 || status >= 500;
}

function getRetryDelay(response: import('http').IncomingMessage, attempt: number): number {
    const header = response.headers['retry-after'];
    const retryAfter: unknown = Array.isArray(header) ? header[0] : header;
    if (typeof retryAfter === 'string' && retryAfter) {
        const seconds = Number(retryAfter);
        if (Number.isFinite(seconds)) {
            return Math.min(Math.max(seconds * 1_000, 0), MAX_RETRY_DELAY_MS);
        }

        const date = Date.parse(retryAfter);
        if (!Number.isNaN(date)) {
            return Math.min(Math.max(date - Date.now(), 0), MAX_RETRY_DELAY_MS);
        }
    }

    return Math.min(INITIAL_RETRY_DELAY_MS * 2 ** (attempt - 1), MAX_RETRY_DELAY_MS);
}

/** Issue a GET with bounded retries, following up to 5 redirects, then hand the 200 response to `onOk`. */
function followRedirects<T>(url: string, onOk: (res: import('http').IncomingMessage) => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const request = (currentUrl: string, redirectsLeft: number, attempt: number): void => {
            https
                .get(currentUrl, (res) => {
                    const status = res.statusCode ?? 0;
                    if (status >= 300 && status < 400 && res.headers.location) {
                        res.resume();
                        if (redirectsLeft <= 0) {
                            reject(new Error(`Too many redirects downloading ${url}.`));
                            return;
                        }
                        request(new URL(res.headers.location, currentUrl).toString(), redirectsLeft - 1, attempt);
                        return;
                    }
                    if (status !== 200) {
                        res.resume();
                        if (isRetryableStatus(status) && attempt < MAX_DOWNLOAD_ATTEMPTS) {
                            const delay = getRetryDelay(res, attempt);
                            console.warn(
                                `[${SCRIPT}] Download failed with status ${status}; retrying in ${delay}ms (attempt ${attempt + 1}/${MAX_DOWNLOAD_ATTEMPTS})...`
                            );
                            setTimeout(() => request(currentUrl, redirectsLeft, attempt + 1), delay);
                            return;
                        }
                        reject(new Error(`Download failed with status ${status}: ${currentUrl}`));
                        return;
                    }
                    onOk(res).then(resolve, reject);
                })
                .on('error', reject);
        };
        request(url, 5, 1);
    });
}
