/* SPDX-License-Identifier: MIT */

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const [base, suite] = process.argv.slice(2);
const changed = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--'], {
	encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
}).split('\0').filter(Boolean);

const docs = /^(?:[^/]+\.md|docs\/.*\.(?:md|png|svg|jpg)|dev\/readme\/.*\.(?:png|svg|jpg)|\.github\/(?:ISSUE_TEMPLATE\/.*|pull_request_template\.md))$/i;
const workflow = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const lightweight = changed.length > 0 && changed.every(file => docs.test(file) || workflow.test(file));
const build = changed.some(file => /^(?:build\/|scripts\/|\.eslint-plugin-local\/|\.github\/workflows\/|[^/]+$)/.test(file));
const extensions = changed.some(file => file.startsWith('extensions/'));
const artcraft = changed.some(file => /^(?:build\/artcraft|src\/vs\/workbench\/contrib\/artcraft)\//.test(file));

if (suite === 'quality') {
	execFileSync('git', ['diff', '--check', base, 'HEAD', '--'], { stdio: 'inherit' });
	for (const file of changed.filter(file => docs.test(file) && file.endsWith('.md') && existsSync(file))) {
		for (const [, link] of readFileSync(file, 'utf8').matchAll(/\]\(([^()\s#?]+)(?:[?#][^)]*)?\)/g)) {
			if (!/^(?:[a-z]+:|\/)/i.test(link) && !existsSync(resolve(dirname(file), decodeURIComponent(link)))) {
				throw new Error(`${file}: missing local link ${link}`);
			}
		}
	}
}

const outputs = {
	lightweight, build, extensions, artcraft,
	client: changed.some(file => file.startsWith('src/') || file.endsWith('package.json') || file.endsWith('pnpm-lock.yaml')),
	workflows: changed.some(file => workflow.test(file)),
	skip: lightweight || (suite === 'extensions' && !extensions)
};
console.log(`${changed.length} changed paths`, outputs);
for (const [key, value] of Object.entries(outputs)) {
	appendFileSync(process.env.GITHUB_OUTPUT!, `${key}=${value}\n`);
}
