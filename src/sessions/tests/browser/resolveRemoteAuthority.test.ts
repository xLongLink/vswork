/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { devContainerSamples, devContainerSampleUri } from '@vswork/agents/common/devContainerSamples.js';
import { RemoteAgentHostEntryType } from '@vswork/agents/common/remoteAgentHostService.js';
import { decodeHex, encodeHex, VSBuffer } from '@vswork/core/common/buffer.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    agentHostAuthority,
    LOCAL_AGENT_HOST_AUTHORITY,
    toAgentHostUri
} from '@vswork/platform/agentHost/common/agentHostUri.js';
import {
    resolveDevContainerSourceWorkspace,
    resolveRemoteAgentHostEntryAuthority,
    resolveRemoteFolderUri,
    sshAuthorityString
} from '@vswork/workbench/contrib/sessions/browser/openInVSCodeUtils.js';
import { IAgentHostSessionsProvider } from '@vswork/workbench/contrib/sessions/common/agentHostSessionsProvider.js';

suite('Open in Editor workspace resolution', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    for (const address of [undefined, 'ssh:server', 'tunnel:server', 'wsl:Ubuntu']) {
        test(`resolves the source workspace from a disconnected container provider on ${address ?? 'local'}`, () => {
            const source = address
                ? toAgentHostUri(URI.file('/home/test/project'), agentHostAuthority(address))
                : URI.file('/Users/test/project');
            const provider = upcastPartial<IAgentHostSessionsProvider>({
                id: 'agenthost-container',
                devContainerSourceWorkspace: source
            });
            const target = resolveDevContainerSourceWorkspace(provider);
            assert.deepStrictEqual(
                {
                    target: target && { folderUri: target.folderUri.toString(), providerId: target.providerId },
                    ordinary: resolveDevContainerSourceWorkspace(
                        upcastPartial<IAgentHostSessionsProvider>({ id: 'agenthost-ordinary' })
                    ),
                    missing: resolveDevContainerSourceWorkspace(undefined)
                },
                {
                    target: {
                        folderUri: source.toString(),
                        providerId: address ? `agenthost-${agentHostAuthority(address)}` : 'local-agent-host'
                    },
                    ordinary: undefined,
                    missing: undefined
                }
            );
        });
    }

    function assertDevContainerAuthority(
        hostPath: string,
        hostAuthority?: string,
        expectedHostPath = hostPath,
        expectedHostAuthority = hostAuthority
    ): void {
        const address = 'devcontainer:container-id';
        const authority = resolveRemoteAgentHostEntryAuthority({
            name: 'Project Dev Container',
            connection: { type: RemoteAgentHostEntryType.DevContainer, address, hostPath, hostAuthority }
        });

        assert.deepStrictEqual(
            {
                authority,
                decodedHostPath: authority
                    ? decodeHex(authority.slice('dev-container+'.length).split('@')[0]).toString()
                    : undefined
            },
            {
                authority: `dev-container+${encodeHex(VSBuffer.fromString(expectedHostPath))}${expectedHostAuthority ? `@${expectedHostAuthority}` : ''}`,
                decodedHostPath: expectedHostPath
            }
        );
    }

    test('encodes sample repository volumes using the Dev Containers extension authority', () => {
        const repository = {
            repositoryPath: 'https://github.com/Microsoft/vscode-remote-try-node',
            volumeName: 'sample-volume',
            folder: 'vscode-remote-try-node'
        };
        const authority = resolveRemoteAgentHostEntryAuthority({
            name: 'Node Sample',
            connection: { type: RemoteAgentHostEntryType.DevContainer, address: 'devcontainer:sample', repository }
        });
        assert.deepStrictEqual(
            authority ? JSON.parse(decodeHex(authority.slice('dev-container+'.length)).toString()) : undefined,
            repository
        );
    });

    test('does not open an unprovisioned sample as a host folder', () => {
        assert.throws(
            () => resolveRemoteFolderUri(devContainerSampleUri(devContainerSamples[0])),
            /Send the first prompt/
        );
    });

    test('does not transfer a window-local remote filesystem without an Editor resolver', () => {
        const remoteFolder = toAgentHostUri(
            URI.file('C:\\Users\\test\\project'),
            agentHostAuthority('cloudsandbox:environment')
        );
        const localFolder = toAgentHostUri(URI.file('/local/project'), LOCAL_AGENT_HOST_AUTHORITY);
        assert.deepStrictEqual(
            {
                sandbox: resolveRemoteFolderUri(remoteFolder),
                local: resolveRemoteFolderUri(localFolder),
                file: resolveRemoteFolderUri(URI.file('/local/project'))
            },
            { sandbox: undefined, local: localFolder, file: URI.file('/local/project') }
        );
    });

    test('returns a Dev Containers authority for a POSIX source folder', () => {
        assertDevContainerAuthority('/Users/test/project');
    });

    test('returns a Dev Containers authority for a Windows drive-letter source folder', () => {
        assertDevContainerAuthority('C:\\Users\\Test User\\project');
    });

    test('returns a Dev Containers authority for a Windows WSL UNC source folder', () => {
        assertDevContainerAuthority('\\\\wsl.localhost\\Ubuntu\\home\\test\\project');
    });

    test('preserves the SSH parent authority when opening a remote Dev Container', () => {
        assertDevContainerAuthority('/home/test/project', 'ssh-remote+server');
    });

    test('preserves the Tunnel parent authority when opening a remote Dev Container', () => {
        assertDevContainerAuthority('/home/test/project', 'tunnel+server.region');
    });

    test('encodes a WSL source as a UNC path without a parent authority', () => {
        assertDevContainerAuthority(
            '/home/test/My Project',
            'wsl+Ubuntu-24.04',
            '\\\\wsl.localhost\\Ubuntu-24.04\\home\\test\\My Project',
            ''
        );
    });

    test('keeps mounted Windows folders scoped to their WSL distribution', () => {
        assertDevContainerAuthority(
            '/mnt/c/Users/test/project',
            'wsl+Fedora',
            '\\\\wsl.localhost\\Fedora\\mnt\\c\\Users\\test\\project',
            ''
        );
    });
});

suite('sshAuthorityString', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('hex-encodes when user is present', () => {
        const result = sshAuthorityString({ hostName: 'myserver', user: 'admin' });
        const decoded = decodeHex(result).toString();
        assert.deepStrictEqual(JSON.parse(decoded), { hostName: 'myserver', user: 'admin' });
    });

    test('hex-encodes when port is present', () => {
        const result = sshAuthorityString({ hostName: 'myserver', port: 2222 });
        const decoded = decodeHex(result).toString();
        assert.deepStrictEqual(JSON.parse(decoded), { hostName: 'myserver', port: 2222 });
    });

    test('hex-encodes when hostName has uppercase letters', () => {
        const result = sshAuthorityString({ hostName: 'MyServer' });
        const decoded = decodeHex(result).toString();
        assert.deepStrictEqual(JSON.parse(decoded), { hostName: 'MyServer' });
    });

    test('hex-encodes with all fields', () => {
        const result = sshAuthorityString({ hostName: 'MyServer.example.com', user: 'root', port: 22 });
        const decoded = decodeHex(result).toString();
        assert.deepStrictEqual(JSON.parse(decoded), { hostName: 'MyServer.example.com', user: 'root', port: 22 });
    });

    test('uses a lowercase host name directly', () => {
        const result = sshAuthorityString({ hostName: 'actualhost' });
        assert.strictEqual(result, 'actualhost');
    });

    test('encodes like Remote - SSH, which identifies the remote by this string', () => {
        const plus: unknown = JSON.parse(decodeHex(sshAuthorityString({ hostName: 'a+b' })).toString());
        assert.deepStrictEqual(
            {
                underscore: sshAuthorityString({ hostName: 'my_host' }),
                ipv6: sshAuthorityString({ hostName: 'fe80::1' }),
                plus
            },
            { underscore: 'my_host', ipv6: 'fe80::1', plus: { hostName: 'a+b' } }
        );
    });
});
