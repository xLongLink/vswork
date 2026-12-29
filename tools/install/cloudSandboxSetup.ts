/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';

import { getPinnedBunVersion } from '../../build/lib/toolchain.ts';
import {
    isCloudSandbox,
    prepareCloudSandbox,
    prepareCloudSandboxBun,
    raiseCloudSandboxFileLimit
} from './cloudSandbox.ts';
import { headerOverlayDir, readNativeBuildConfig } from './nativeBuildEnv.ts';
import { getNodeGypHeadersDirectory } from './nodeGypHeaders.ts';

const root = fs.realpathSync.native(path.dirname(path.dirname(import.meta.dirname)));

async function acquireSetupLock(lockFile: string): Promise<() => void> {
    const deadline = performance.now() + 20 * 60_000;
    while (true) {
        let descriptor: number;
        try {
            descriptor = fs.openSync(lockFile, 'wx');
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
                throw error;
            }
            let owner: number;
            try {
                owner = Number(fs.readFileSync(lockFile, 'utf8'));
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                    continue;
                }
                throw error;
            }
            if (Number.isSafeInteger(owner) && owner > 1) {
                try {
                    process.kill(owner, 0);
                } catch (error) {
                    const code = (error as NodeJS.ErrnoException).code;
                    if (code === 'ESRCH') {
                        throw new Error(
                            `Cloud Sandbox setup: stale lock ${lockFile} belongs to exited process ${owner}. Remove it after confirming no setup is running, then retry.`,
                            { cause: error }
                        );
                    }
                    if (code !== 'EPERM') {
                        throw error;
                    }
                }
            }
            if (performance.now() >= deadline) {
                throw new Error(
                    `Cloud Sandbox setup: timed out waiting for ${lockFile}. If its owning process has exited, remove the stale lock before retrying.`,
                    { cause: error }
                );
            }
            await setTimeout(100);
            continue;
        }
        try {
            fs.writeFileSync(descriptor, String(process.pid));
        } catch (error) {
            fs.unlinkSync(lockFile);
            throw error;
        } finally {
            fs.closeSync(descriptor);
        }
        return () => fs.unlinkSync(lockFile);
    }
}

function setupFingerprint(): string {
    const hash = createHash('sha256').update(
        JSON.stringify([process.env.GITHUB_ENVIRONMENT_ID, process.arch, getPinnedBunVersion(root)])
    );
    for (const file of [
        'build/lib/toolchain.ts',
        'tools/install/cloudSandbox.ts',
        'tools/install/cloudSandboxSetup.ts',
        'tools/install/nativeBuildEnv.ts',
        'tools/install/nodeGypHeaders.ts',
        'tools/install/preinstall.ts'
    ]) {
        hash.update(file).update(fs.readFileSync(path.join(root, file)));
    }
    // The runtimes whose headers the preinstall downloads, without the rest of the manifests.
    for (const dir of ['.', 'build/runtimes']) {
        hash.update(dir).update(JSON.stringify(readNativeBuildConfig(path.join(root, dir)) ?? null));
    }
    if (fs.existsSync(headerOverlayDir)) {
        for (const file of fs.readdirSync(headerOverlayDir).sort()) {
            hash.update(file).update(fs.readFileSync(path.join(headerOverlayDir, file)));
        }
    }
    return hash.digest('hex');
}

/**
 * Whether node-gyp's cache still has the headers that the preinstall installs for the native
 * modules of the repository root.
 */
function hasElectronHeaders(): boolean {
    const target = readNativeBuildConfig(root)?.target;
    const directory = target === undefined ? undefined : getNodeGypHeadersDirectory(target);
    return directory === undefined || fs.existsSync(directory);
}

if (isCloudSandbox()) {
    // Bun downloads and OS packages are shared across checkouts.
    const directory = path.join(os.homedir(), '.local/share/vscode-cloud-sandbox');
    fs.mkdirSync(directory, { recursive: true });
    const release = await acquireSetupLock(path.join(directory, 'setup.lock'));
    try {
        const stateFile = path.join(root, '.build/cloud-sandbox-setup');
        const fingerprint = setupFingerprint();
        const completed =
            fs.existsSync(stateFile) && fs.readFileSync(stateFile, 'utf8') === fingerprint && hasElectronHeaders();
        if (!completed) {
            prepareCloudSandbox();
        }
        const runtime = prepareCloudSandboxBun()!;
        // These limits belong to processes, not the cached checkout setup.
        const agentPid = process.argv[2] === '--agent-pid' ? Number(process.argv[3]) : process.ppid;
        raiseCloudSandboxFileLimit(agentPid);
        raiseCloudSandboxFileLimit(process.pid);
        if (!completed) {
            execFileSync(runtime, ['tools/install/preinstall.ts'], { cwd: root, stdio: 'inherit' });
            fs.mkdirSync(path.dirname(stateFile), { recursive: true });
            fs.writeFileSync(stateFile, fingerprint);
        }
        console.log('Cloud Sandbox prerequisites are ready. Use "bun run setup" to build native dependencies.');
    } finally {
        release();
    }
}
