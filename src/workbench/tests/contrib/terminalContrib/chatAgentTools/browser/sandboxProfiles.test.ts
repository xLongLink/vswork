/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { timeout } from '@vswork/core/common/async.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { AgentNetworkDomainSettingId } from '@vswork/platform/networkFilter/common/settings.js';
import { readSandboxProfiles } from '@vswork/platform/sandbox/common/sandboxProfiles.js';
import { AgentSandboxSettingId as Sandbox } from '@vswork/platform/sandbox/common/settings.js';
import {
    InMemoryStorageService,
    StorageScope,
    StorageTarget,
    WillSaveStateReason
} from '@vswork/platform/storage/common/storage.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';

import { SandboxProfilesInput } from '../../../../../src/contrib/terminalContrib/chatAgentTools/browser/sandboxProfilesInput.js';

suite('Sandbox profiles editor', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    const domains = AgentNetworkDomainSettingId.AllowedNetworkDomains;

    function setup() {
        const storage = disposables.add(new InMemoryStorageService());
        const config = new TestConfigurationService({ [domains]: ['original.example'] });
        const open = () => disposables.add(new SandboxProfilesInput(storage, config));
        return { storage, config, open };
    }

    /** Selects New Profile, then renames the profile and saves it. */
    async function create(input: SandboxProfilesInput, name: string) {
        input.createProfile();
        draft(input).name = name;
        await input.save();
        return input.profiles.find((profile) => profile.name === name.trim())!;
    }

    function draft(input: SandboxProfilesInput) {
        assert.ok(input.draft);
        return input.draft;
    }

    test('starts empty; New Profile saves a profile from current settings to this machine only', async () => {
        const { storage, config, open } = setup();
        const input = open();
        const initial = { selected: input.draft, profiles: input.profiles.length };
        input.createProfile();
        const created = { name: draft(input).name, saved: input.profiles.map((p) => p.name), dirty: input.isDirty() };
        // Editing a profile changes only the profile, not the user's settings.
        const list = draft(input).settings[domains];
        assert.ok(Array.isArray(list));
        list.push('new.example');
        draft(input).name = ' Remote ';
        await input.save();
        input.createProfile();
        const otherWindow = open();
        otherWindow.select(otherWindow.profiles.find((p) => p.name === 'Remote'));
        assert.deepStrictEqual(
            {
                initial,
                created,
                next: draft(input).name,
                otherWindow: [draft(otherWindow).name, draft(otherWindow).settings[domains]],
                machineScoped: storage
                    .keys(StorageScope.APPLICATION_SHARED, StorageTarget.MACHINE)
                    .includes('chat.sandboxProfiles.v1'),
                synced:
                    storage.keys(StorageScope.APPLICATION_SHARED, StorageTarget.USER).length +
                    storage.keys(StorageScope.PROFILE, StorageTarget.USER).length,
                settings: config.getValue(domains)
            },
            {
                initial: { selected: undefined, profiles: 0 },
                created: { name: 'sandbox_profile_1', saved: ['sandbox_profile_1'], dirty: false },
                next: 'sandbox_profile_1',
                otherWindow: ['Remote', ['original.example', 'new.example']],
                machineScoped: true,
                synced: 0,
                settings: ['original.example']
            }
        );
    });

    test('saves valid changes automatically; invalid changes stay unsaved', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            const { storage, open } = setup();
            const input = open();
            const strict = await create(input, 'Strict');
            draft(input).settings[domains] = ['edited.example'];
            input.changed();
            const library = () => readSandboxProfiles(storage).find((p) => p.id === strict.id)?.settings[domains];
            const pending = { dirty: input.isDirty(), library: library() };
            await timeout(500);
            const saved = { dirty: input.isDirty(), library: library() };
            draft(input).name = '';
            input.changed();
            await timeout(500);
            assert.deepStrictEqual(
                {
                    pending,
                    saved,
                    invalid: { dirty: input.isDirty(), library: readSandboxProfiles(storage).map((p) => p.name) }
                },
                {
                    pending: { dirty: false, library: ['original.example'] },
                    saved: { dirty: false, library: ['edited.example'] },
                    invalid: { dirty: true, library: ['Strict'] }
                }
            );
        }));

    test('rejects duplicate names and updates by stable ID', async () => {
        const { open } = setup();
        const input = open();
        const local = await create(input, 'Local');
        input.createProfile();
        draft(input).name = ' local ';
        await assert.rejects(input.save());
        await input.revert();
        input.select(local);
        draft(input).name = 'Renamed';
        await input.save();
        assert.deepStrictEqual(
            open().profiles.map((p) => [p.id, p.name]),
            [
                [local.id, 'Renamed'],
                [input.profiles[1].id, 'sandbox_profile_1']
            ]
        );
    });

    test('edits of a profile deleted in another window are not saved and do not bring it back', async () => {
        const { storage, open } = setup();
        const editor = open();
        const strict = await create(editor, 'Strict');
        draft(editor).name = 'Strict v2';
        editor.changed();
        const otherWindow = open();
        otherWindow.deleteProfile(strict.id);
        editor.flush();
        assert.deepStrictEqual(
            { library: readSandboxProfiles(storage).map((p) => p.name), selected: editor.draft?.name },
            { library: [], selected: undefined }
        );
    });

    test('invalid JSON text is an unsaved change that blocks saving until fixed or discarded', async () => {
        const { storage, open } = setup();
        const input = open();
        await create(input, 'Strict');
        const key = Sandbox.AgentSandboxUserConfiguredPaths;
        input.setInvalidText(key, '{ "readwritePaths": [');
        const invalid = { dirty: input.isDirty(), text: input.invalidText(key), error: !!input.saveError };
        await assert.rejects(input.save());
        await input.revert();
        assert.deepStrictEqual(
            {
                invalid,
                reverted: { dirty: input.isDirty(), text: input.invalidText(key), error: input.saveError },
                library: readSandboxProfiles(storage).map((p) => p.name)
            },
            {
                invalid: { dirty: true, text: '{ "readwritePaths": [', error: true },
                reverted: { dirty: false, text: undefined, error: undefined },
                library: ['Strict']
            }
        );
    });

    test('shows library changes from another window without discarding an edit in progress', async () => {
        const { open } = setup();
        const input = open();
        const shared = await create(input, 'Shared');
        const viewer = open();
        const editor = open();
        viewer.select(shared);
        editor.select(shared);
        draft(editor).name = 'Local edit';
        draft(input).name = 'Renamed';
        await input.save();
        assert.deepStrictEqual([draft(viewer).name, draft(editor).name], ['Renamed', 'Local edit']);
    });

    test('saves a pending valid edit when storage saves state before the window closes', async () => {
        const { storage, open } = setup();
        const input = open();
        await create(input, 'Strict');
        draft(input).name = 'Renamed';
        input.changed();
        const pending = readSandboxProfiles(storage).map((p) => p.name);
        await storage.flush(WillSaveStateReason.SHUTDOWN);
        assert.deepStrictEqual(
            { pending, saved: readSandboxProfiles(storage).map((p) => p.name) },
            { pending: ['Strict'], saved: ['Renamed'] }
        );
    });

    test('a name taken or freed in another window updates whether a kept edit is saved', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            const { storage, open } = setup();
            const other = open();
            const edited = await create(other, 'Edited');
            const conflicting = await create(other, 'Other');
            const editor = open();
            editor.select(edited);
            draft(editor).name = 'Strict';
            editor.changed();
            other.select(conflicting);
            draft(other).name = 'Strict';
            await other.save();
            const taken = { dirty: editor.isDirty(), error: editor.saveError };
            draft(other).name = 'Other';
            await other.save();
            const freed = editor.isDirty();
            await timeout(500);
            assert.deepStrictEqual(
                { taken, freed, library: readSandboxProfiles(storage).map((p) => p.name) },
                {
                    taken: { dirty: true, error: 'A profile with that name already exists.' },
                    freed: false,
                    library: ['Strict', 'Other']
                }
            );
        }));

    test('stamps updatedAt on create and save and clears dirty state', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            const { storage, open } = setup();
            const input = open();
            const created = input.createProfile();
            const createdAt = created.updatedAt;
            await timeout(50);
            draft(input).name = 'Updated';
            await input.save();
            const saved = readSandboxProfiles(storage).find((p) => p.id === created.id);
            assert.deepStrictEqual(
                {
                    hasCreatedTimestamp: typeof createdAt === 'number',
                    advanced:
                        typeof saved?.updatedAt === 'number' &&
                        typeof createdAt === 'number' &&
                        saved.updatedAt > createdAt,
                    dirty: input.isDirty()
                },
                { hasCreatedTimestamp: true, advanced: true, dirty: false }
            );
        }));
});
