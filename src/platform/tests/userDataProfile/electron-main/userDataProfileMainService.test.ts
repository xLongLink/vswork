/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Schemas } from '@vswork/core/common/network.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import {
    AbstractNativeEnvironmentService,
    INativeEnvironmentPaths
} from '../../../src/environment/common/environmentService.js';
import { FileService } from '../../../src/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../src/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../src/log/common/log.js';
import product from '../../../src/product/common/product.js';
import { SaveStrategy, StateService } from '../../../src/state/node/stateService.js';
import { UriIdentityService } from '../../../src/uriIdentity/common/uriIdentityService.js';
import { UserDataProfilesMainService } from '../../../src/userDataProfile/electron-main/userDataProfile.js';

const ROOT = URI.file('tests').with({ scheme: 'vscode-tests' });

class TestEnvironmentService extends AbstractNativeEnvironmentService {
    constructor(private readonly _appSettingsHome: URI) {
        const userDataDir = _appSettingsHome.fsPath.replace(/\/User$/, '');
        const paths: INativeEnvironmentPaths = { userDataDir, homeDir: userDataDir, tmpDir: userDataDir };
        super({ _: [] }, paths, { _serviceBrand: undefined, ...product });
    }
    override get userHome() {
        return this._appSettingsHome;
    }
    override get userRoamingDataHome() {
        return this._appSettingsHome.with({ scheme: Schemas.vscodeUserData });
    }
    override get extensionsPath() {
        return joinPath(this.userRoamingDataHome, 'extensions.json').path;
    }
    override get stateResource() {
        return joinPath(this.userRoamingDataHome, 'state.json');
    }
    override get cacheHome() {
        return joinPath(this.userRoamingDataHome, 'cache');
    }
}

suite('UserDataProfileMainService', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    let testObject: UserDataProfilesMainService;
    let environmentService: TestEnvironmentService;
    let stateService: StateService;

    setup(async () => {
        const logService = new NullLogService();
        const fileService = disposables.add(new FileService(logService));
        const fileSystemProvider = disposables.add(new InMemoryFileSystemProvider());
        disposables.add(fileService.registerProvider(Schemas.vscodeUserData, fileSystemProvider));

        environmentService = new TestEnvironmentService(joinPath(ROOT, 'User'));
        stateService = disposables.add(
            new StateService(SaveStrategy.DELAYED, environmentService, logService, fileService)
        );

        testObject = disposables.add(
            new UserDataProfilesMainService(
                stateService,
                disposables.add(new UriIdentityService(fileService)),
                environmentService,
                fileService,
                logService
            )
        );
        await stateService.init();
    });

    test('default profile', () => {
        assert.strictEqual(testObject.defaultProfile.isDefault, true);
    });

    test('profiles always include default profile', () => {
        assert.deepStrictEqual(testObject.profiles.length, 1);
        assert.deepStrictEqual(testObject.profiles[0].isDefault, true);
    });

    test('default profile when there are profiles', async () => {
        await testObject.createNamedProfile('test');
        assert.strictEqual(testObject.defaultProfile.isDefault, true);
    });

    test('default profile when profiles are removed', async () => {
        const profile = await testObject.createNamedProfile('test');
        await testObject.removeProfile(profile);
        assert.strictEqual(testObject.defaultProfile.isDefault, true);
    });

    test('when no profile is set', async () => {
        await testObject.createNamedProfile('profile1');

        assert.equal(testObject.getProfileForWorkspace({ id: 'id' }), undefined);
        assert.equal(
            testObject.getProfileForWorkspace({ id: 'id', configPath: environmentService.userRoamingDataHome }),
            undefined
        );
        assert.equal(
            testObject.getProfileForWorkspace({ id: 'id', uri: environmentService.userRoamingDataHome }),
            undefined
        );
    });

    test('set profile to a workspace', async () => {
        const workspace = { id: 'id', configPath: environmentService.userRoamingDataHome };
        const profile = await testObject.createNamedProfile('profile1');

        await testObject.setProfileForWorkspace(workspace, profile);

        assert.strictEqual(testObject.getProfileForWorkspace(workspace)?.id, profile.id);
    });

    test('set profile to a folder', async () => {
        const workspace = { id: 'id', uri: environmentService.userRoamingDataHome };
        const profile = await testObject.createNamedProfile('profile1');

        await testObject.setProfileForWorkspace(workspace, profile);

        assert.strictEqual(testObject.getProfileForWorkspace(workspace)?.id, profile.id);
    });

    test('set profile to a window', async () => {
        const workspace = { id: 'id' };
        const profile = await testObject.createNamedProfile('profile1');

        await testObject.setProfileForWorkspace(workspace, profile);

        assert.strictEqual(testObject.getProfileForWorkspace(workspace)?.id, profile.id);
    });
});
