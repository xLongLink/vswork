/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { deepStrictEqual, strictEqual } from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { SandboxHelperService } from '../../../src/sandbox/node/sandboxHelper.js';

suite('SandboxHelperService', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('does not inspect sandbox dependencies on non-Linux platforms', async () => {
        let findCalled = false;
        const result = await SandboxHelperService.checkSandboxDependenciesWith(
            () =>
                asPromise(() => {
                    findCalled = true;
                    return undefined;
                }),
            false
        );

        strictEqual(result, undefined);
        strictEqual(findCalled, false);
    });

    test('reports missing bubblewrap without running its capability probe', async () => {
        let probeCalled = false;
        const result = await SandboxHelperService.checkSandboxDependenciesWith(
            (command) => asPromise(() => (command === 'socat' ? '/usr/bin/socat' : undefined)),
            true,
            () =>
                asPromise(() => {
                    probeCalled = true;
                    return { usable: true };
                })
        );

        strictEqual(probeCalled, false);
        strictEqual(result?.bubblewrapInstalled, false);
        strictEqual(result?.bubblewrapUsable, false);
        strictEqual(result?.socatInstalled, true);
    });

    test('reports bubblewrap usable when its capability probe succeeds', async () => {
        let probedCommand: string | undefined;
        const result = await SandboxHelperService.checkSandboxDependenciesWith(
            (command) => asPromise(() => `/usr/bin/${command}`),
            true,
            (command) =>
                asPromise(() => {
                    probedCommand = command;
                    return { usable: true };
                })
        );

        strictEqual(probedCommand, '/usr/bin/bwrap');
        deepStrictEqual(result, {
            bubblewrapInstalled: true,
            bubblewrapUsable: true,
            bubblewrapError: undefined,
            socatInstalled: true,
            dependencyInstallCommand: undefined
        });
    });

    test('reports the probe error when bubblewrap is unusable', async () => {
        const result = await SandboxHelperService.checkSandboxDependenciesWith(
            (command) => asPromise(() => `/usr/bin/${command}`),
            true,
            () => Promise.resolve({ usable: false, error: 'No permissions to create namespace' }),
            undefined,
            () => Promise.resolve(true)
        );

        deepStrictEqual(result, {
            bubblewrapInstalled: true,
            bubblewrapUsable: false,
            bubblewrapError: 'No permissions to create namespace',
            socatInstalled: true,
            dependencyInstallCommand: undefined,
            apparmorRestrictsUnprivilegedUserNamespaces: true
        });
    });

    for (const [distributionId, packageManager, expectedCommand] of [
        ['debian', 'apt-get', 'sudo apt-get update && sudo apt-get install -y'],
        ['ubuntu', 'apt', 'sudo apt update && sudo apt install -y'],
        ['fedora', 'dnf', 'sudo dnf install -y'],
        ['centos', 'yum', 'sudo yum install -y'],
        ['arch', 'pacman', 'sudo pacman -S --needed --noconfirm'],
        ['opensuse', 'zypper', 'sudo zypper --non-interactive install'],
        ['alpine', 'apk', 'sudo apk add']
    ] as const) {
        test(`detects ${packageManager} for dependency installation`, async () => {
            const result = await SandboxHelperService.checkSandboxDependenciesWith(
                (command) =>
                    asPromise(() =>
                        command === 'socat' || command === 'sudo' || command === packageManager
                            ? `/usr/bin/${command}`
                            : undefined
                    ),
                true,
                undefined,
                () => Promise.resolve({ distributionIds: [distributionId], isRoot: false })
            );

            strictEqual(result?.dependencyInstallCommand, expectedCommand);
        });
    }

    test('uses ID_LIKE to detect a derivative distribution', async () => {
        const result = await SandboxHelperService.checkSandboxDependenciesWith(
            (command) =>
                asPromise(() => (['socat', 'sudo', 'dnf'].includes(command) ? `/usr/bin/${command}` : undefined)),
            true,
            undefined,
            () => Promise.resolve({ distributionIds: ['custom-linux', 'fedora'], isRoot: false })
        );

        strictEqual(result?.dependencyInstallCommand, 'sudo dnf install -y');
    });

    test('uses the native package manager when multiple managers are available', async () => {
        const result = await SandboxHelperService.checkSandboxDependenciesWith(
            (command) =>
                asPromise(() =>
                    ['socat', 'sudo', 'apt-get', 'pacman'].includes(command) ? `/usr/bin/${command}` : undefined
                ),
            true,
            undefined,
            () => Promise.resolve({ distributionIds: ['arch'], isRoot: false })
        );

        strictEqual(result?.dependencyInstallCommand, 'sudo pacman -S --needed --noconfirm');
    });

    test('does not use sudo when running as root', async () => {
        const result = await SandboxHelperService.checkSandboxDependenciesWith(
            (command) => asPromise(() => (['socat', 'apk'].includes(command) ? `/usr/bin/${command}` : undefined)),
            true,
            undefined,
            () => Promise.resolve({ distributionIds: ['alpine'], isRoot: true })
        );

        strictEqual(result?.dependencyInstallCommand, 'apk add');
    });

    test('does not use sudo for chained apt-get commands when running as root', async () => {
        const result = await SandboxHelperService.checkSandboxDependenciesWith(
            (command) => asPromise(() => (['socat', 'apt-get'].includes(command) ? `/usr/bin/${command}` : undefined)),
            true,
            undefined,
            () => Promise.resolve({ distributionIds: ['debian'], isRoot: true })
        );

        strictEqual(result?.dependencyInstallCommand, 'apt-get update && apt-get install -y');
    });

    test('does not offer dependency installation to a non-root user without sudo', async () => {
        const result = await SandboxHelperService.checkSandboxDependenciesWith(
            (command) => asPromise(() => (['socat', 'pacman'].includes(command) ? `/usr/bin/${command}` : undefined)),
            true,
            undefined,
            () => Promise.resolve({ distributionIds: ['arch'], isRoot: false })
        );

        strictEqual(result?.dependencyInstallCommand, undefined);
    });

    test('does not offer dependency installation without a supported package manager', async () => {
        const result = await SandboxHelperService.checkSandboxDependenciesWith(
            (command) => asPromise(() => (command === 'socat' ? '/usr/bin/socat' : undefined)),
            true,
            undefined,
            () => Promise.resolve({ distributionIds: ['unknown'], isRoot: false })
        );

        strictEqual(result?.dependencyInstallCommand, undefined);
    });
});
