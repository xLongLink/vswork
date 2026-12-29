/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('architecture verification waits for the last Mach-O file before reporting success', async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'app with spaces-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const header = Buffer.alloc(32);
    header.writeUInt32LE(0xfeedfacf);
    header.writeUInt32LE(0x01000007, 4);
    header.writeUInt32LE(2, 12);
    await Bun.write(join(dir, 'helper'), header);

    const script = join(import.meta.dirname, '../../../src/desktop/packaging/darwin/verify-macho.ts');
    const verify = (arch: string) =>
        Bun.$`${process.execPath} ${script} ${arch}`
            .env({ ...process.env, APP_PATH: dir })
            .quiet()
            .nothrow();
    assert.strictEqual((await verify('x64')).exitCode, 0);
    const mismatch = await verify('arm64');
    assert.strictEqual(mismatch.exitCode, 1);
    assert.match(mismatch.stderr.toString(), /helper/);
});
