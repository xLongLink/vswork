import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { resolveWorktreeIncludePaths } from '../extensions/git/src/worktreeInclude.ts';

const { selectPaths } = createRequire(import.meta.url)('./dist/worktree.node');

test('worktree copies agree across native and source builds', async () => {
	const files = ['.env', 'lib/app.js', 'lib/nested/é.js', 'space dir/a', 'tracked', 'parent/f', 'dir'];
	const ignored = files.join('\0') + '\0';
	for (const included of [ignored, files.slice(1, 3).join('\0'), 'lib/app.js\0.env\0', '']) {
		for (const directories of ['lib/\0space dir/\0', '']) {
			for (const excluded of [[], ['lib/nested'], ['space dir/']]) {
				const args = [ignored, included, directories, 'tracked\0parent\0dir/child\0', excluded];
				assert.deepEqual(await selectPaths(...args), resolveWorktreeIncludePaths(...args));
			}
		}
	}
});
