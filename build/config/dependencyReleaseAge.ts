/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Check new dependency versions against the registry and release-age policies.
//
//   bun build/config/dependencyReleaseAge.ts --base <commit> [--head <commit>] [--now <ISO date>]

import path from 'path';

import { parseBunLockfile } from '../../src/core/build/bunLock.ts';

export type Ecosystem = 'npm' | 'crates';

export type PackageSource =
    | { readonly kind: 'registry' }
    | { readonly kind: 'local' }
    /** A git repository of ALLOWED_CARGO_GIT_REPOSITORIES, which is neither checked for its source nor for its age. */
    | { readonly kind: 'allowed'; readonly description: string }
    | { readonly kind: 'other'; readonly description: string };

export interface ILockedPackage {
    readonly ecosystem: Ecosystem;
    readonly name: string;
    readonly version: string;
    readonly source: PackageSource;
}

export interface IReleaseAgePolicy {
    /** The minimum age of a version, in minutes, or undefined when the policy sets none. */
    readonly minimumReleaseAge: number | undefined;
    readonly exclude: readonly string[];
    /** Exclusions that a version must match as well, those of the base when a change edits the policy. */
    readonly alsoExclude?: readonly string[];
    /** The configuration file that defines the policy. */
    readonly file: string | undefined;
}

export type Release = { readonly kind: 'published'; readonly publishedAt: Date } | { readonly kind: 'notFound' };

export interface IRegistry {
    /** Throws when the registry cannot be reached. */
    release(ecosystem: Ecosystem, name: string, version: string): Promise<Release>;
}

export interface IViolation {
    readonly lockfile: string;
    readonly name: string;
    readonly version: string;
    readonly message: string;
}

const NPM_REGISTRY = 'https://registry.npmjs.org/';
const CRATES_IO_SOURCES = ['registry+https://github.com/rust-lang/crates.io-index', 'sparse+https://index.crates.io/'];

/**
 * The git repositories that Cargo.lock may take crates from at any revision, though they're not on crates.io: the Dev
 * Tunnels SDK, and the SSH library that it and the CLI use. They're compared with the whole host and path of the source.
 */
const ALLOWED_CARGO_GIT_REPOSITORIES = new Set([
    'https://github.com/microsoft/dev-tunnels',
    'https://github.com/microsoft/vscode-russh'
]);

/** The source of a Cargo package: crates.io, a git repository that ALLOWED_CARGO_GIT_REPOSITORIES lists, or another one. */
export function cargoSource(source: string): PackageSource {
    if (CRATES_IO_SOURCES.includes(source)) {
        return { kind: 'registry' };
    }
    if (source.startsWith('git+')) {
        const description = `git repository ${source.slice(4)}`;
        let url: URL | undefined;
        try {
            url = new URL(source.slice(4));
        } catch {
            // Then it isn't allowed.
        }
        const repository =
            url && !url.username && !url.password && !url.port
                ? `${url.protocol}//${url.hostname}${url.pathname}`
                : undefined;
        return repository && ALLOWED_CARGO_GIT_REPOSITORIES.has(repository)
            ? { kind: 'allowed', description }
            : { kind: 'other', description };
    }
    return { kind: 'other', description: `registry ${source}` };
}

const UNSUPPORTED_LOCKFILES = new Set([
    'pnpm-lock.yaml',
    'package-lock.json',
    'npm-shrinkwrap.json',
    'yarn.lock',
    'bun.lockb'
]);

export function isLockfile(file: string): boolean {
    const name = path.posix.basename(file);
    return name === 'bun.lock' || name === 'Cargo.lock';
}

function assertNoConflictMarkers(text: string): void {
    if (/^(<{7}|>{7}|={7})(\s|$)/m.test(text)) {
        throw new Error('contains merge conflict markers');
    }
}

/** A version that a registry publishes, rather than a git, URL or path specifier in the version field. */
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The URL of the tarball that registry.npmjs.org publishes for a version. A lockfile that names another tarball of the
 * registry, such as one of a newer package, for a locked version would install it under that name and version.
 */
function registryTarball(name: string, version: string): string {
    return `${NPM_REGISTRY}${name}/-/${name.slice(name.lastIndexOf('/') + 1)}-${version}.tgz`;
}

function bunSource(name: string, version: string, tarball?: string, integrity?: string): PackageSource {
    if (/^(link|file|workspace):/.test(version) || tarball?.startsWith('file:')) {
        return { kind: 'local' };
    }
    if (tarball && tarball !== registryTarball(name, version)) {
        return {
            kind: 'other',
            description: tarball.startsWith(NPM_REGISTRY)
                ? `tarball ${tarball}, which is not the registry tarball of ${name}@${version}`
                : `tarball ${tarball}`
        };
    }
    if (!integrity || typeof integrity !== 'string') {
        throw new Error(`cannot read the source of ${name}@${version}`);
    }
    return SEMVER.test(version)
        ? { kind: 'registry' }
        : { kind: 'other', description: `the version specifier ${version}` };
}

/**
 * Lists the `[[package]]` entries of a Cargo lockfile. Packages without a `source` are crates of the workspace. Cargo
 * writes the lockfile in a fixed layout, and the reader accepts only that layout in the `[[package]]` tables: `name`,
 * `version`, `source` and `checksum` as plain double-quoted strings, and `dependencies` as an array of them. Anything
 * else, such as quoted keys, escapes or an unterminated array, fails the check, rather than being read as no source.
 */
export function parseCargoLockfile(text: string): ILockedPackage[] {
    assertNoConflictMarkers(text);
    const packages: ILockedPackage[] = [];
    let current: Record<string, string> | undefined;
    // Other tables, such as [metadata] or [[patch.unused]], don't list installed packages.
    let inOtherTable = false;
    let inDependencies = false;
    const keys = new Set<string>();
    const flush = () => {
        if (current) {
            if (!current.name || !current.version) {
                throw new Error(
                    `has a [[package]] without a name or version${current.name ? ` (${current.name})` : ''}`
                );
            }
            const source = current.source;
            packages.push({
                ecosystem: 'crates',
                name: current.name,
                version: current.version,
                source: source === undefined ? { kind: 'local' } : cargoSource(source)
            });
        }
        current = undefined;
    };
    const lines = text.split(/\r?\n/);
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        const fail = (): never => {
            throw new Error(`line ${index + 1}: cannot read: ${line.slice(0, 120)}`);
        };
        if (inDependencies) {
            if (line === ']') {
                inDependencies = false;
            } else if (!/^ "[^"\\]*",$/.test(line)) {
                fail();
            }
            continue;
        }
        if (line.trim() === '' || /^#/.test(line)) {
            continue;
        }
        if (line.startsWith('[')) {
            flush();
            keys.clear();
            inOtherTable = line !== '[[package]]';
            if (!inOtherTable) {
                current = {};
            } else if (!/^(\[[A-Za-z][\w.-]*\]|\[\[[A-Za-z][\w.-]*\]\])$/.test(line) || /^\[\[?package\b/.test(line)) {
                fail();
            }
            continue;
        }
        // TOML allows each key once per table.
        const key = /^("[^"\\]*"|[A-Za-z0-9_-]+) =/.exec(line)?.[1];
        if (key !== undefined) {
            if (keys.has(key)) {
                fail();
            }
            keys.add(key);
        }
        if (inOtherTable) {
            // Cargo writes only plain string fields and dependency arrays in its other tables, such as the checksums of
            // version 1 [metadata] or [[patch.unused]]. They don't list installed packages, but must still be readable.
            if (line === 'dependencies = [') {
                inDependencies = true;
            } else if (
                !/^("[^"\\]*"|[A-Za-z0-9_-]+) = "[^"\\]*"$/.test(line) &&
                !/^dependencies = \[( "[^"\\]*",)* ?\]$/.test(line)
            ) {
                fail();
            }
            continue;
        }
        if (!current) {
            // The format version is the only top-level key that Cargo writes.
            if (!/^version = \d+$/.test(line)) {
                fail();
            }
            continue;
        }
        const field = /^(name|version|source|checksum) = "([^"\\]*)"$/.exec(line);
        if (field) {
            if (Object.hasOwn(current, field[1])) {
                fail();
            }
            current[field[1]] = field[2];
        } else if (line === 'dependencies = [') {
            inDependencies = true;
        } else if (!/^dependencies = \[( "[^"\\]*",)* ?\]$/.test(line)) {
            fail();
        }
    }
    if (inDependencies) {
        throw new Error('has an unterminated dependencies array');
    }
    flush();
    return packages;
}

export function parseLockfile(file: string, text: string): ILockedPackage[] {
    switch (path.posix.basename(file)) {
        case 'bun.lock':
            return Object.values(parseBunLockfile(text).packages).map(([id, url, , integrity]) => {
                const at = id.indexOf('@', 1);
                if (at < 1) {
                    throw new Error(`Invalid package: ${id}`);
                }
                const name = id.slice(0, at);
                const version = id.slice(at + 1);
                return { ecosystem: 'npm', name, version, source: bunSource(name, version, url, integrity) };
            });
        case 'Cargo.lock':
            return parseCargoLockfile(text);
        default:
            throw new Error(`Unsupported lockfile: ${file}`);
    }
}

export function isRegistryConfiguration(file: string): boolean {
    return /(^|\/)(bunfig\.toml|\.npmrc|\.cargo\/config(\.toml)?)$/.test(file);
}

export function registryConfigurationProblems(file: string, text: string): string[] {
    const basename = path.posix.basename(file);
    if (basename === '.npmrc') {
        const problems: string[] = [];
        for (const line of text.split(/\r?\n/)) {
            if (/^\s*([;#].*)?$/.test(line)) {
                continue;
            }
            // INI decodes quoted keys and values, and nests keys under [sections].
            const setting = /^\s*([^=]*?)\s*=\s*(.*?)\s*$/.exec(line);
            if (!setting) {
                problems.push(`${file} has a line that this check can't read: ${line}`);
                continue;
            }
            const key = decodeIniString(setting[1]);
            if (
                key === undefined ||
                (/registry/i.test(key) && !/^(@[^:\s]+:)?registry$/.test(key) && !/^\/\/[^\s]*:_/.test(key))
            ) {
                problems.push(`${file} has a registry setting that this check can't read: ${setting[1]}`);
            } else if (
                /^(@[^:\s]+:)?registry$/.test(key) &&
                !/^https:\/\/registry\.npmjs\.org\/?$/.test(decodeIniString(setting[2]) ?? '')
            ) {
                problems.push(`${file} sets ${key} to ${setting[2]}. Dependencies must come from registry.npmjs.org.`);
            }
        }
        return problems;
    }
    if (basename === 'config' || basename === 'config.toml') {
        // Cargo source replacement or patches in .cargo/config(.toml) can fetch crates that Cargo.lock still lists as coming
        // from crates.io. The check doesn't read TOML, so any of these words, or an escape that could spell one, fails it.
        const content = text
            .split(/\r?\n/)
            .filter((line) => !/^\s*#/.test(line))
            .join('\n');
        return /\b(source|registry|registries|replace-with|patch|paths)\b|\\[uU]/.test(content)
            ? [
                  `${file} may replace or patch where Cargo downloads crates from, which this check doesn't read. Dependencies must come from crates.io.`
              ]
            : [];
    }
    const install = bunInstallSettings(text);
    return Object.hasOwn(install, 'registry') || Object.hasOwn(install, 'scopes')
        ? [`${file} overrides the npm registry`]
        : [];
}

/** Decodes an INI key or value as npm reads it: a double-quoted string as JSON, a single-quoted one as is. */
function decodeIniString(value: string): string | undefined {
    const trimmed = value.trim();
    if (trimmed.startsWith('"')) {
        try {
            const decoded: unknown = JSON.parse(trimmed);
            return typeof decoded === 'string' ? decoded : undefined;
        } catch {
            return undefined;
        }
    }
    if (trimmed.startsWith("'")) {
        return trimmed.endsWith("'") && trimmed.length > 1 ? trimmed.slice(1, -1) : undefined;
    }
    // An unquoted value ends at an unescaped ; or #, and a backslash escapes \, ; and #, as the ini package reads it.
    let decoded = '';
    for (let index = 0; index < trimmed.length; index++) {
        const char = trimmed[index];
        if (char === '\\' && '\\;#'.includes(trimmed[index + 1] ?? '')) {
            decoded += trimmed[++index];
        } else if (char === ';' || char === '#') {
            break;
        } else {
            decoded += char;
        }
    }
    return decoded.trim();
}

function bunInstallSettings(text: string): Record<string, unknown> {
    const config = Bun.TOML.parse(text);
    if (!isRecord(config) || config.install === undefined) {
        return {};
    }
    if (!isRecord(config.install)) {
        throw new Error('bunfig.toml install must be a table');
    }
    return config.install;
}

export function parseReleaseAgePolicy(text: string, file: string): IReleaseAgePolicy {
    const { minimumReleaseAge, minimumReleaseAgeExcludes: exclude } = bunInstallSettings(text);
    if (
        minimumReleaseAge !== undefined &&
        (typeof minimumReleaseAge !== 'number' ||
            !Number.isSafeInteger(minimumReleaseAge) ||
            minimumReleaseAge < 0 ||
            minimumReleaseAge > 99_999_999)
    ) {
        throw new Error(`cannot read the minimumReleaseAge of ${file}: ${JSON.stringify(minimumReleaseAge)}`);
    }
    if (exclude !== undefined && (!Array.isArray(exclude) || !exclude.every((item) => typeof item === 'string'))) {
        throw new Error(`cannot read the minimumReleaseAgeExcludes of ${file}: ${JSON.stringify(exclude)}`);
    }
    return {
        minimumReleaseAge: minimumReleaseAge !== undefined ? minimumReleaseAge / 60 : undefined,
        exclude: exclude ?? [],
        file
    };
}
function globToRegExp(glob: string): RegExp {
    return new RegExp(
        `^${glob
            .split('*')
            .map((part) => part.replace(/[.+?^${}()|[\]\\/]/g, '\\$&'))
            .join('.*')}$`
    );
}

/**
 * A package name or a name pattern with `*`
 * exempts every version, and `name@1.0.0 || 1.0.1` exempts the listed versions.
 */
export function isExcluded(name: string, version: string, exclude: readonly string[]): boolean {
    return exclude.some((pattern) => {
        const at = pattern.indexOf('@', 1);
        const namePattern = at === -1 ? pattern : pattern.slice(0, at);
        if (!globToRegExp(namePattern).test(name)) {
            return false;
        }
        return (
            at === -1 ||
            pattern
                .slice(at + 1)
                .split('||')
                .some((excluded) => excluded.trim() === version)
        );
    });
}

function packageId(pkg: ILockedPackage): string {
    return `${pkg.ecosystem}:${pkg.name}@${pkg.version}`;
}

function entryId(pkg: ILockedPackage): string {
    return `${packageId(pkg)}:${pkg.source.kind === 'other' ? pkg.source.description : pkg.source.kind}`;
}

/** The packages of a lockfile at the head that it does not have, from the same source, at the base. */
export function addedPackages(base: readonly ILockedPackage[], head: readonly ILockedPackage[]): ILockedPackage[] {
    const existing = new Set(base.map(entryId));
    const added = new Map<string, ILockedPackage>();
    for (const pkg of head) {
        if (!existing.has(entryId(pkg))) {
            added.set(entryId(pkg), pkg);
        }
    }
    return [...added.values()];
}

export interface ILockfileChange {
    readonly lockfile: string;
    readonly added: readonly ILockedPackage[];
    readonly policy: IReleaseAgePolicy;
}

function formatMinutes(minutes: number): string {
    return minutes % 1440 === 0 ? `${minutes / 1440} days` : `${minutes} minutes`;
}

/**
 * Checks the added packages: each must come from the official registry, and unless the policy excludes it, must have been
 * published at least `minimumReleaseAge` minutes before `now`. Versions that any lockfile of the base already locks are
 * not checked for age again.
 */
export async function checkChanges(
    changes: readonly ILockfileChange[],
    lockedOnBase: ReadonlySet<string>,
    registry: IRegistry,
    now: Date
): Promise<IViolation[]> {
    const violations: IViolation[] = [];
    const checks: Promise<void>[] = [];
    for (const { lockfile, added, policy } of changes) {
        for (const pkg of added) {
            const violation = (message: string) =>
                violations.push({ lockfile, name: pkg.name, version: pkg.version, message });
            if (pkg.source.kind === 'local' || pkg.source.kind === 'allowed') {
                continue;
            }
            if (pkg.source.kind === 'other') {
                violation(
                    `${pkg.name}@${pkg.version} comes from ${pkg.source.description}. Dependencies must come from ${pkg.ecosystem === 'npm' ? 'registry.npmjs.org' : 'crates.io'}.`
                );
                continue;
            }
            const minimumReleaseAge = policy.minimumReleaseAge;
            if (
                minimumReleaseAge === undefined ||
                lockedOnBase.has(packageId(pkg)) ||
                (pkg.ecosystem === 'npm' &&
                    isExcluded(pkg.name, pkg.version, policy.exclude) &&
                    (policy.alsoExclude === undefined || isExcluded(pkg.name, pkg.version, policy.alsoExclude)))
            ) {
                continue;
            }
            checks.push(
                registry.release(pkg.ecosystem, pkg.name, pkg.version).then((release) => {
                    if (release.kind === 'notFound') {
                        violation(
                            `${pkg.name}@${pkg.version} is not published on ${pkg.ecosystem === 'npm' ? 'registry.npmjs.org' : 'crates.io'}.`
                        );
                        return;
                    }
                    const eligibleAt = new Date(release.publishedAt.getTime() + minimumReleaseAge * 60_000);
                    if (Number.isNaN(eligibleAt.getTime())) {
                        violation(
                            `${pkg.name}@${pkg.version} has no valid date from which the minimumReleaseAge of ${policy.file} allows it.`
                        );
                        return;
                    }
                    if (eligibleAt > now) {
                        violation(
                            `${pkg.name}@${pkg.version} was published on ${release.publishedAt.toISOString()}. The minimumReleaseAge of ${policy.file} (${formatMinutes(minimumReleaseAge)}) allows it from ${eligibleAt.toISOString()}.`
                        );
                    }
                })
            );
        }
    }
    await Promise.all(checks);
    return violations.sort(
        (a, b) =>
            a.lockfile.localeCompare(b.lockfile) || a.name.localeCompare(b.name) || a.version.localeCompare(b.version)
    );
}

/** Runs at most `limit` of the tasks at the same time, at least `intervalMs` apart. */
export function createLimiter(limit: number, intervalMs = 0): <T>(task: () => Promise<T>) => Promise<T> {
    let running = 0;
    let lastStart = 0;
    const queue: (() => void)[] = [];
    const next = () => {
        if (running >= limit || queue.length === 0) {
            return;
        }
        const wait = Math.max(0, lastStart + intervalMs - Date.now());
        if (wait > 0) {
            setTimeout(next, wait);
            return;
        }
        running++;
        lastStart = Date.now();
        queue.shift()!();
    };
    return (task) =>
        new Promise((resolve, reject) => {
            queue.push(() => {
                Promise.resolve()
                    .then(task)
                    .finally(() => {
                        running--;
                        next();
                    })
                    .then(resolve, reject);
            });
            next();
        });
}

const RETRY_DELAYS_MS = [2_000, 10_000, 30_000];

type FetchJson = (
    url: string,
    headers: Record<string, string>
) => Promise<{ readonly status: number; readonly body: unknown }>;

async function fetchJson(
    url: string,
    headers: Record<string, string>
): Promise<{ readonly status: number; readonly body: unknown }> {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
    return { status: response.status, body: response.ok ? await response.json() : undefined };
}

/** Looks up publish dates on registry.npmjs.org and crates.io, retrying failed requests. */
export function createPublicRegistry(get: FetchJson = fetchJson, retryDelaysMs = RETRY_DELAYS_MS): IRegistry {
    const npmLimit = createLimiter(8);
    // The crates.io crawler policy asks for at most one request per second.
    const cratesLimit = createLimiter(1, 1_000);
    const packuments = new Map<
        string,
        Promise<{ readonly versions?: Record<string, unknown>; readonly time?: Record<string, string> } | undefined>
    >();

    // Each attempt, including retries, waits for its turn, so that retries keep to the limit too.
    const getWithRetries = async (
        url: string,
        headers: Record<string, string>,
        limit: <T>(task: () => Promise<T>) => Promise<T>
    ) => {
        for (let attempt = 0; ; attempt++) {
            let error: string;
            try {
                const { status, body } = await limit(() => get(url, headers));
                if (status === 404) {
                    return undefined;
                }
                if (status >= 200 && status < 300) {
                    return body;
                }
                error = `HTTP ${status}`;
            } catch (e) {
                error = e instanceof Error ? e.message : String(e);
            }
            if (attempt >= retryDelaysMs.length) {
                throw new Error(`GET ${url} failed: ${error}`);
            }
            await new Promise((resolve) => {
                setTimeout(resolve, retryDelaysMs[attempt]);
            });
        }
    };

    return {
        async release(ecosystem, name, version) {
            if (ecosystem === 'npm') {
                let packument = packuments.get(name);
                if (!packument) {
                    packument = getWithRetries(
                        `${NPM_REGISTRY}${name.replace('/', '%2F')}`,
                        { accept: 'application/json' },
                        npmLimit
                    ) as Promise<
                        | { readonly versions?: Record<string, unknown>; readonly time?: Record<string, string> }
                        | undefined
                    >;
                    packuments.set(name, packument);
                }
                const { time, versions } = (await packument) ?? {};
                const published = versions?.[version] ? time?.[version] : undefined;
                return published ? { kind: 'published', publishedAt: new Date(published) } : { kind: 'notFound' };
            }
            const body = (await getWithRetries(
                `https://crates.io/api/v1/crates/${encodeURIComponent(name)}/${encodeURIComponent(version)}`,
                {
                    accept: 'application/json',
                    'user-agent': 'microsoft/vscode dependency release age check (https://github.com/microsoft/vscode)'
                },
                cratesLimit
            )) as { readonly version?: { readonly created_at?: string } } | undefined;
            const created = body?.version?.created_at;
            return created ? { kind: 'published', publishedAt: new Date(created) } : { kind: 'notFound' };
        }
    };
}

function git(cwd: string, ...args: string[]): string {
    const result = Bun.spawnSync(['git', ...args], { cwd });
    if (!result.success) {
        throw new Error(result.stderr.toString().trim() || `git ${args[0]} failed`);
    }
    return result.stdout.toString();
}

function readAt(cwd: string, revision: string, file: string): string | undefined {
    try {
        return git(cwd, 'show', `${revision}:${file}`);
    } catch {
        return undefined;
    }
}

/** Lists paths NUL-separated, so that git doesn't quote the ones with unusual characters. */
function listLockfiles(cwd: string, revision: string): string[] {
    return git(cwd, 'ls-tree', '-r', '-z', '--name-only', revision).split('\0').filter(isLockfile);
}

/** Use the nearest install policy, or the root policy for Cargo. */
function findPolicy(cwd: string, revision: string, lockfile: string): IReleaseAgePolicy {
    const isCargo = path.posix.basename(lockfile) === 'Cargo.lock';
    for (let dir = isCargo ? '.' : path.posix.dirname(lockfile); ; dir = path.posix.dirname(dir)) {
        const file = path.posix.join(dir, 'bunfig.toml');
        const text = readAt(cwd, revision, file);
        if (text !== undefined) {
            const policy = parseReleaseAgePolicy(text, file);
            // The exclusions name npm packages.
            return isCargo ? { ...policy, exclude: [] } : policy;
        }
        if (dir === '.') {
            return { minimumReleaseAge: undefined, exclude: [], file: undefined };
        }
    }
}

/** Read the package manager and version without the optional integrity suffix. */
export function packageManagerPackage(packageJson: string | undefined): ILockedPackage | undefined {
    if (packageJson === undefined) {
        return undefined;
    }
    const packageManager = (JSON.parse(packageJson) as { readonly packageManager?: string }).packageManager;
    const match = packageManager ? /^(bun|pnpm|npm|yarn)@([^+]+)/.exec(packageManager) : null;
    return match ? { ecosystem: 'npm', name: match[1], version: match[2], source: { kind: 'registry' } } : undefined;
}

/**
 * The stricter of the policies of the base and the head, so that a change can't relax the policy that checks it: the
 * larger minimumReleaseAge, and only versions that the exclusions of both exempt.
 */
export function stricterPolicy(base: IReleaseAgePolicy, head: IReleaseAgePolicy): IReleaseAgePolicy {
    const ages = [base.minimumReleaseAge, head.minimumReleaseAge].filter((age) => age !== undefined);
    return {
        minimumReleaseAge: ages.length ? Math.max(...ages) : undefined,
        exclude: head.exclude,
        alsoExclude: base.exclude,
        file: head.file ?? base.file
    };
}

export interface ICheckResult {
    readonly lockfiles: readonly string[];
    readonly checked: number;
    readonly violations: readonly IViolation[];
    readonly errors: readonly string[];
    /** Registry configurations that route packages away from registry.npmjs.org, which fail the check. */
    readonly problems: readonly string[];
    /** Changes of the release-age policy, which the check reports but doesn't apply. */
    readonly notices: readonly string[];
}

/** Checks the lockfiles that differ between the base and the head commits. */
export async function checkRevisions(
    base: string,
    head: string,
    registry: IRegistry,
    now: Date,
    cwd = process.cwd()
): Promise<ICheckResult> {
    const changedFiles = git(cwd, 'diff', '--name-only', '-z', '--no-renames', base, head).split('\0').filter(Boolean);
    // Registry versions that the base already locks, which pass the age check. Only registry entries count: a git crate
    // foo@1.0.0 doesn't make a newly published foo@1.0.0 on crates.io older.
    const lockedOnBase = new Set<string>();
    const basePackages = new Map<string, ILockedPackage[]>();
    const errors: string[] = [];
    const problems: string[] = [];
    const notices: string[] = [];
    for (const lockfile of listLockfiles(cwd, base)) {
        try {
            const packages = parseLockfile(lockfile, readAt(cwd, base, lockfile) ?? '');
            if (changedFiles.includes(lockfile)) basePackages.set(lockfile, packages);
            for (const pkg of packages) {
                if (pkg.source.kind === 'registry') {
                    lockedOnBase.add(packageId(pkg));
                }
            }
        } catch {
            // A broken lockfile of the base locks nothing.
        }
    }

    // A change to a policy is read, so that one the check can't read fails it, and reported. The check applies the
    // stricter of the base and the head policies (see stricterPolicy).
    // Every registry configuration of the head, whether or not this change edits it, as it applies to every lockfile.
    for (const file of git(cwd, 'ls-tree', '-r', '-z', '--name-only', head).split('\0')) {
        if (UNSUPPORTED_LOCKFILES.has(path.posix.basename(file))) {
            errors.push(`${file}: unsupported lockfile`);
        }
        if (!isRegistryConfiguration(file)) {
            continue;
        }
        try {
            problems.push(...registryConfigurationProblems(file, readAt(cwd, head, file) ?? ''));
        } catch (error) {
            errors.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    for (const file of changedFiles.filter((file) => path.posix.basename(file) === 'bunfig.toml')) {
        const headText = readAt(cwd, head, file);
        if (headText === undefined) {
            continue;
        }
        try {
            const headPolicy = parseReleaseAgePolicy(headText, file);
            const baseText = readAt(cwd, base, file);
            const basePolicy = baseText === undefined ? undefined : parseReleaseAgePolicy(baseText, file);
            if (
                !basePolicy ||
                basePolicy.minimumReleaseAge !== headPolicy.minimumReleaseAge ||
                basePolicy.exclude.join('\n') !== headPolicy.exclude.join('\n')
            ) {
                notices.push(
                    `${file} changes the release-age policy. This check applies the stricter of the policies of the base and of this change.`
                );
            }
        } catch (error) {
            errors.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    const policyFor = (file: string): IReleaseAgePolicy =>
        stricterPolicy(findPolicy(cwd, base, file), findPolicy(cwd, head, file));

    const changes: ILockfileChange[] = [];
    for (const lockfile of changedFiles.filter(isLockfile)) {
        const headText = readAt(cwd, head, lockfile);
        if (headText === undefined) {
            continue;
        }
        let added: ILockedPackage[];
        let policy: IReleaseAgePolicy;
        try {
            policy = policyFor(lockfile);
            added = addedPackages(basePackages.get(lockfile) ?? [], parseLockfile(lockfile, headText));
        } catch (error) {
            errors.push(`${lockfile}: ${error instanceof Error ? error.message : String(error)}`);
            continue;
        }
        changes.push({ lockfile, added, policy });
    }

    if (changedFiles.includes('package.json')) {
        let basePackageManager: ILockedPackage | undefined;
        try {
            basePackageManager = packageManagerPackage(readAt(cwd, base, 'package.json'));
        } catch {
            // The head's package manager counts as added.
        }
        try {
            const headPackageManager = packageManagerPackage(readAt(cwd, head, 'package.json'));
            if (
                headPackageManager &&
                (!basePackageManager || packageId(basePackageManager) !== packageId(headPackageManager))
            ) {
                changes.push({
                    lockfile: 'package.json',
                    added: [headPackageManager],
                    policy: policyFor('package.json')
                });
            }
        } catch (error) {
            errors.push(`package.json: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    const violations = await checkChanges(changes, lockedOnBase, registry, now);
    return {
        lockfiles: changes.map((change) => change.lockfile),
        checked: changes.reduce((count, change) => count + change.added.length, 0),
        violations,
        errors,
        problems,
        notices
    };
}

function escapeAnnotation(value: string): string {
    return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeProperty(value: string): string {
    return escapeAnnotation(value).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

async function main(argv: readonly string[]): Promise<number> {
    const option = (name: string) => {
        const index = argv.indexOf(name);
        return index === -1 ? undefined : argv[index + 1];
    };
    const base = option('--base');
    if (!base) {
        console.error(
            'Usage: bun build/config/dependencyReleaseAge.ts --base <commit> [--head <commit>] [--now <ISO date>]'
        );
        return 2;
    }
    const head = option('--head') ?? 'HEAD';
    const now = option('--now') ? new Date(option('--now')!) : new Date();

    let result: ICheckResult;
    try {
        result = await checkRevisions(base, head, createPublicRegistry(), now);
    } catch (error) {
        console.log(
            `::error title=Dependency release age::${escapeAnnotation(error instanceof Error ? error.message : String(error))}`
        );
        return 1;
    }

    for (const notice of result.notices) {
        console.log(`::notice title=Dependency release age::${escapeAnnotation(notice)}`);
    }
    for (const error of result.errors) {
        console.log(`::error title=Dependency release age::${escapeAnnotation(`Cannot read ${error}`)}`);
    }
    for (const problem of result.problems) {
        console.log(`::error title=Dependency release age::${escapeAnnotation(problem)}`);
    }
    for (const violation of result.violations) {
        console.log(
            `::error file=${escapeProperty(violation.lockfile)},title=Dependency release age::${escapeAnnotation(violation.message)}`
        );
    }
    const failed = result.violations.length > 0 || result.errors.length > 0 || result.problems.length > 0;
    const summary = !failed
        ? `Checked ${result.checked} added package versions in ${result.lockfiles.length} changed lockfiles: all come from the official registries and meet the minimum release age.`
        : `Checked ${result.checked} added package versions in ${result.lockfiles.length} changed lockfiles: ${result.violations.length} violate the dependency policy${result.errors.length ? `, ${result.errors.length} files cannot be read` : ''}${result.problems.length ? `, and ${result.problems.length} registry settings route packages elsewhere` : ''}.`;
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY && failed) {
        const { appendFileSync } = await import('fs');
        const rows = result.violations.map(
            (violation) =>
                `| \`${violation.lockfile}\` | \`${violation.name}@${violation.version}\` | ${violation.message.replace(/\|/g, '\\|')} |`
        );
        appendFileSync(
            process.env.GITHUB_STEP_SUMMARY,
            [
                '### Dependency release age',
                '',
                summary,
                '',
                ...(rows.length ? ['| Lockfile | Package | Problem |', '| --- | --- | --- |', ...rows, ''] : []),
                ...result.errors.map((error) => `- Cannot read ${error}`),
                ...result.problems.map((problem) => `- ${problem}`),
                ''
            ].join('\n')
        );
    }
    return failed ? 1 : 0;
}

if (import.meta.main) {
    process.exitCode = await main(process.argv.slice(2));
}
