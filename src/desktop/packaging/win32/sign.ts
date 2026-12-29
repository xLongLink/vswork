/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import cp from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import { clearTimeout, setTimeout } from 'node:timers';
import os from 'os';
import path from 'path';

class Temp {
    private _files: string[] = [];

    tmpNameSync(): string {
        const file = path.join(os.tmpdir(), crypto.randomBytes(20).toString('hex'));
        this._files.push(file);
        return file;
    }

    dispose(): void {
        for (const file of this._files) {
            try {
                fs.unlinkSync(file);
            } catch {
                // noop
            }
        }
    }
}

interface Params {
    readonly keyCode: string;
    readonly operationSetCode: string;
    readonly parameters: { readonly parameterName: string; readonly parameterValue: string }[];
    readonly toolName: string;
    readonly toolVersion: string;
}

function getParams(type: string): Params[] {
    switch (type) {
        case 'sign-windows':
            return [
                {
                    keyCode: 'CP-230012',
                    operationSetCode: 'SigntoolSign',
                    parameters: [
                        { parameterName: 'OpusName', parameterValue: 'VS Code' },
                        { parameterName: 'OpusInfo', parameterValue: 'https://code.visualstudio.com/' },
                        { parameterName: 'Append', parameterValue: '/as' },
                        { parameterName: 'FileDigest', parameterValue: '/fd "SHA256"' },
                        { parameterName: 'PageHash', parameterValue: '/NPH' },
                        {
                            parameterName: 'TimeStamp',
                            parameterValue: '/tr "http://rfc3161.gtm.corp.microsoft.com/TSS/HttpTspServer" /td sha256'
                        }
                    ],
                    toolName: 'sign',
                    toolVersion: '1.0'
                },
                {
                    keyCode: 'CP-230012',
                    operationSetCode: 'SigntoolVerify',
                    parameters: [{ parameterName: 'VerifyAll', parameterValue: '/all' }],
                    toolName: 'sign',
                    toolVersion: '1.0'
                }
            ];
        case 'sign-windows-appx':
            return [
                {
                    keyCode: 'CP-229979',
                    operationSetCode: 'SigntoolSign',
                    parameters: [
                        { parameterName: 'OpusName', parameterValue: 'VS Code' },
                        { parameterName: 'OpusInfo', parameterValue: 'https://code.visualstudio.com/' },
                        { parameterName: 'FileDigest', parameterValue: '/fd "SHA256"' },
                        { parameterName: 'PageHash', parameterValue: '/NPH' },
                        {
                            parameterName: 'TimeStamp',
                            parameterValue: '/tr "http://rfc3161.gtm.corp.microsoft.com/TSS/HttpTspServer" /td sha256'
                        }
                    ],
                    toolName: 'sign',
                    toolVersion: '1.0'
                },
                {
                    keyCode: 'CP-229979',
                    operationSetCode: 'SigntoolVerify',
                    parameters: [],
                    toolName: 'sign',
                    toolVersion: '1.0'
                }
            ];
        default:
            throw new Error(`Sign type ${type} not found`);
    }
}

export const DEFAULT_ESRP_STALL_TIMEOUT_MINUTES = 20;

/**
 * How long a Windows ESRP session may wait on its remaining operations without
 * any of them completing. Across 115 sampled sign jobs the longest such wait was
 * 5.3 minutes, so a session waiting this long is stuck (one stuck operation has
 * held a job until its 90 minute limit).
 */
export function getEsrpStallTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
    const minutes = Number(env.VSCODE_ESRP_STALL_TIMEOUT_MINUTES);
    return (Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_ESRP_STALL_TIMEOUT_MINUTES) * 60_000;
}

/**
 * Tracks an ESRP session's progress from its output. ESRP prints
 * `N file(s) remaining, FileIds: ...` whenever its set of pending operations
 * changes and `Signed file: ...` for each file it replaces. In between it only
 * polls the status of the pending operations.
 */
export class EsrpProgress {
    remaining: number | undefined;
    fileIds = '';
    private lastProgressAt: number;
    private partialLine = '';

    constructor(now = Date.now()) {
        this.lastProgressAt = now;
    }

    write(chunk: string, now = Date.now()): void {
        const lines = (this.partialLine + chunk).split(/\r?\n/);
        this.partialLine = lines.pop() ?? '';
        for (const line of lines) {
            const remaining = /(\d+) file\(s\) remaining(?:, FileIds: (.*))?/.exec(line);
            if (remaining) {
                const count = Number(remaining[1]);
                if (count !== this.remaining) {
                    this.remaining = count;
                    this.lastProgressAt = now;
                }
                this.fileIds = remaining[2]?.trim() ?? '';
            } else if (line.includes('Signed file: ')) {
                this.lastProgressAt = now;
            }
        }
    }

    /** How long the session has waited without progress, once ESRP reported pending operations. */
    stalledForMs(now = Date.now()): number {
        return this.remaining ? now - this.lastProgressAt : 0;
    }
}

function killProcessTree(child: cp.ChildProcess): void {
    if (child.pid === undefined) {
        return;
    }
    if (process.platform === 'win32') {
        cp.spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
        child.kill('SIGKILL');
    }
}

/** Matches the stdin authentication handshake used by EsrpCodeSigning 6.1.3 and ESRP CLI 6.0.26. */
function startEsrpProcess(command: string, args: string[], systemAccessToken?: string) {
    const env = { ...process.env };
    if (systemAccessToken !== undefined) {
        for (const name of Object.keys(env)) {
            if (
                [
                    'SYSTEM_ACCESSTOKEN',
                    'ENDPOINT_AUTH_SYSTEMVSSCONNECTION',
                    'ENDPOINT_AUTH_PARAMETER_SYSTEMVSSCONNECTION_ACCESSTOKEN'
                ].includes(name.toUpperCase())
            ) {
                delete env[name];
            }
        }
    }

    const child = cp.spawn(command, args, {
        env,
        stdio: [systemAccessToken === undefined ? 'inherit' : 'pipe', 'pipe', 'inherit']
    });
    let inputReady = systemAccessToken === undefined;
    let startupOutput = '\n';
    let inputFailure: Error | undefined;
    let startupDeadline: ReturnType<typeof setTimeout> | undefined;
    let resolveExit!: (exitCode: number | null) => void;
    const terminate = () => {
        killProcessTree(child);
        // Don't wait on a process that survived the kill.
        const timer: NodeJS.Timeout = setTimeout(() => resolveExit(null), 30_000);
        timer.unref();
    };
    const exited = new Promise<number | null>((resolve, reject) => {
        resolveExit = resolve;
        child.once('error', (error: NodeJS.ErrnoException) => {
            clearTimeout(startupDeadline);
            const code = ['ENOENT', 'EACCES', 'EPERM', 'ENOEXEC'].includes(error.code ?? '') ? error.code : 'UNKNOWN';
            reject(
                new Error(
                    `Failed to start the ESRP CLI (${code}). Check the CLI and .NET installation and permissions.`
                )
            );
        });
        child.once('close', (code) => {
            clearTimeout(startupDeadline);
            if (inputFailure) {
                reject(inputFailure);
            } else if (code === 0 && !inputReady) {
                reject(
                    new Error(
                        'ESRP CLI exited without confirming authentication input. Update the task and CLI together.'
                    )
                );
            } else {
                resolve(code);
            }
        });
    });

    child.stdout!.on('data', (data: Buffer) => {
        process.stdout.write(data);
        if (!inputReady) {
            const output = startupOutput + data.toString('utf8');
            const marker = '\nESRP_AUTH_INPUT_READY';
            if (output.includes(`${marker}\n`) || output.includes(`${marker}\r\n`)) {
                inputReady = true;
                startupOutput = '';
                clearTimeout(startupDeadline);
            } else {
                startupOutput = output.slice(-(marker.length + 1));
            }
        }
    });

    if (systemAccessToken !== undefined) {
        startupDeadline = setTimeout(() => {
            inputFailure = new Error(
                'Timed out after 60 seconds waiting for the ESRP CLI to read authentication input.'
            );
            terminate();
        }, 60_000);
        child.stdin!.on('error', () => {
            clearTimeout(startupDeadline);
            inputFailure ??= new Error('Failed to deliver authentication input to the ESRP CLI.');
            terminate();
        });
        child.stdin!.end(`${systemAccessToken}\n`, 'utf8');
    }

    return { child, exited, terminate };
}

/**
 * Runs an ESRP session and stops it once it stops making progress, so a stuck
 * operation fails the sign step in minutes instead of holding the job until its
 * time limit. The signed files are replaced in place as they complete, so the
 * session isn't resubmitted here. A stage retry signs fresh, unsigned artifacts.
 */
export async function runWithEsrpStallGuard(
    command: string,
    args: string[],
    stallTimeoutMs: number,
    pollIntervalMs = 15_000,
    systemAccessToken?: string
): Promise<{ exitCode: number | null; stalled?: EsrpProgress }> {
    const progress = new EsrpProgress();
    const { child, exited, terminate } = startEsrpProcess(command, args, systemAccessToken);
    child.stdout!.on('data', (data: Buffer) => {
        progress.write(data.toString());
    });

    let stalled: EsrpProgress | undefined;
    const timer = setInterval(() => {
        if (progress.stalledForMs() >= stallTimeoutMs) {
            clearInterval(timer);
            stalled = progress;
            terminate();
        }
    }, pollIntervalMs);

    try {
        return { exitCode: await exited, stalled };
    } finally {
        clearInterval(timer);
    }
}

export function main([esrpCliPath, type, folderPath, pattern]: string[]): Promise<void> {
    const token = process.env['SYSTEM_ACCESSTOKEN'];
    if (!token?.trim() || /[\r\n]/.test(token) || token.trim().length > 32767) {
        throw new Error('Missing or invalid SYSTEM_ACCESSTOKEN for ESRP signing.');
    }
    const systemAccessToken = token.trim();
    const tmp = new Temp();
    process.on('exit', () => tmp.dispose());

    const patternPath = tmp.tmpNameSync();
    fs.writeFileSync(patternPath, pattern);

    const paramsPath = tmp.tmpNameSync();
    fs.writeFileSync(paramsPath, JSON.stringify(getParams(type)));

    const dotnetVersion = cp.execSync('dotnet --version', { encoding: 'utf8' }).trim();
    const adoTaskVersion = path.basename(path.dirname(path.dirname(esrpCliPath)));

    const federatedTokenData = {
        jobId: process.env['SYSTEM_JOBID'],
        planId: process.env['SYSTEM_PLANID'],
        projectId: process.env['SYSTEM_TEAMPROJECTID'],
        hub: process.env['SYSTEM_HOSTTYPE'],
        uri: process.env['SYSTEM_COLLECTIONURI'],
        managedIdentityId: process.env['VSCODE_ESRP_CLIENT_ID'],
        managedIdentityTenantId: process.env['VSCODE_ESRP_TENANT_ID'],
        serviceConnectionId: process.env['VSCODE_ESRP_SERVICE_CONNECTION_ID'],
        systemAccessTokenSource: 'stdin'
    };

    const args = [
        esrpCliPath,
        'vsts.sign',
        '-a',
        process.env['ESRP_CLIENT_ID']!,
        '-d',
        process.env['ESRP_TENANT_ID']!,
        '-k',
        JSON.stringify({ akv: 'vscode-esrp' }),
        '-z',
        JSON.stringify({ akv: 'vscode-esrp', cert: 'esrp-sign' }),
        '-f',
        folderPath,
        '-p',
        patternPath,
        '-u',
        'false',
        '-x',
        'regularSigning',
        '-b',
        'input.json',
        '-l',
        'AzSecPack_PublisherPolicyProd.xml',
        '-y',
        'inlineSignParams',
        '-j',
        paramsPath,
        '-c',
        '9997',
        '-t',
        '60',
        '-g',
        '10',
        '-v',
        'Tls12',
        '-s',
        'https://api.esrp.microsoft.com/api/v1',
        '-m',
        '0',
        '-o',
        'Microsoft',
        '-i',
        'https://www.microsoft.com',
        '-n',
        '5',
        '-r',
        'true',
        '-w',
        dotnetVersion,
        '-skipAdoReportAttachment',
        'false',
        '-pendingAnalysisWaitTimeoutMinutes',
        '5',
        '-adoTaskVersion',
        adoTaskVersion,
        '-resourceUri',
        'https://msazurecloud.onmicrosoft.com/api.esrp.microsoft.com',
        '-esrpClientId',
        process.env['ESRP_CLIENT_ID']!,
        '-useMSIAuthentication',
        'true',
        '-federatedTokenData',
        JSON.stringify(federatedTokenData)
    ];
    const timeout = getEsrpStallTimeoutMs();
    return runWithEsrpStallGuard('dotnet', args, timeout, undefined, systemAccessToken).then(
        ({ exitCode, stalled }) => {
            if (stalled) {
                throw new Error(
                    `ESRP signing stalled: ${stalled.remaining} pending for ${timeout / 60_000} minutes (FileIds: ${stalled.fileIds}). Retry the stage; signed files were replaced in place.`
                );
            }
            if (exitCode !== 0) {
                throw new Error(`ESRP signing failed: dotnet exited with code ${exitCode}`);
            }
        }
    );
}

if (import.meta.main) {
    const file = process.argv[2];
    await main([process.env['EsrpCliDllPath']!, 'sign-windows', path.dirname(file), path.basename(file)]);
}
