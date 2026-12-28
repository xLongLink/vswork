/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface PathConfig {
	modules: string[];
	tests?: { unit?: string[]; integration?: string[]; runners?: string[] };
	runEverything?: Record<string, string[]>;
	runEveryIntegrationTest?: Record<string, string[]>;
}

// Bun.Glob accepts malformed patterns as non-matches. Reject them before selecting tests.
function compile(pattern: string) {
	const source = pattern.startsWith('!') ? pattern.slice(1) : pattern;
	function invalid(reason: string): never {
		throw new Error(`invalid glob pattern '${pattern}'`, { cause: `error parsing glob '${source}': ${reason}` });
	}
	let glob = '';
	const groups: string[][] = [];
	const chars = [...source];
	for (let i = 0; i < chars.length; i++) {
		const c = chars[i];
		if (c === '\\') {
			if (++i === chars.length) {
				invalid(`dangling '\\'`);
			}
			glob += c + chars[i];
		} else if (c === '*') {
			const start = i;
			while (chars[i + 1] === '*') {
				i++;
			}
			const recursive =
				i === start + 1 && (!glob || glob.endsWith('/')) && (chars[i + 1] === '/' || i + 1 === chars.length || (glob && /[,}]/.test(chars[i + 1])));
			glob += recursive ? '**' : '*';
		} else if (c === '[') {
			glob += '[';
			if (chars[i + 1] === '^' || chars[i + 1] === '!') {
				glob += chars[++i];
			}
			// A leading ] is a literal. In chained ranges the last endpoint wins.
			do {
				const low = chars[++i];
				glob += low;
				let high: string | undefined;
				while (chars[i + 1] === '-' && chars[i + 2] && chars[i + 2] !== ']') {
					i += 2;
					high = chars[i];
					if (low.codePointAt(0)! > high.codePointAt(0)!) {
						invalid(`invalid range; '${low}' > '${high}'`);
					}
				}
				if (high) {
					glob += '-' + high;
				}
			} while (i + 1 < chars.length && chars[i + 1] !== ']');
			if (++i >= chars.length) {
				invalid(`unclosed character class; missing ']'`);
			}
			glob += ']';
		} else if (c === '{') {
			groups.push([glob]);
			glob = '';
		} else if ((c === ',' && groups.length) || c === '}') {
			const group = groups.at(-1);
			if (!group) {
				invalid(`unopened alternate group; missing '{' (maybe escape '}' with '[}]'?)`);
			}
			if (glob) {
				group.push(glob);
			}
			glob = '';
			if (c === '}') {
				groups.pop();
				const prefix = group.shift()!;
				glob = prefix + (group.length > 1 ? `{${group.join(',')}}` : (group[0] ?? ''));
			}
		} else {
			glob += c;
		}
	}
	if (groups.length) {
		invalid(`unclosed alternate group; missing '}' (maybe escape '{' with '[{]'?)`);
	}
	if (glob.startsWith('!')) {
		glob = '\\' + glob;
	}
	// Ripple's ? and character classes consume one UTF-8 byte.
	if (glob.includes('?') || glob.includes('[')) {
		const bytes = (text: string) => Buffer.from(text).toString('latin1');
		const matcher = new Bun.Glob(bytes(glob));
		return (path: string) => matcher.match(bytes(path));
	}
	const matcher = new Bun.Glob(glob);
	return (path: string) => matcher.match(path);
}

function patterns(globs: string[] = []) {
	const include: ReturnType<typeof compile>[] = [];
	const exclude: ReturnType<typeof compile>[] = [];
	for (const glob of globs) {
		(glob.startsWith('!') ? exclude : include).push(compile(glob));
	}
	const excludes = (file: string) => exclude.some(match => match(file));
	return { matches: (file: string) => include.some(match => match(file)) && !excludes(file), excludes };
}

function triggers(groups: Record<string, string[]> = {}) {
	const ordered = Object.keys(groups)
		.sort((a, b) => Buffer.from(a).compare(Buffer.from(b)))
		.map(reason => ({ reason, ...patterns(groups[reason]) }));
	return {
		reason: (file: string) => ordered.find(group => group.matches(file))?.reason,
		excludes: (file: string) => ordered.some(group => group.excludes(file))
	};
}

export function classifier(config: PathConfig) {
	const modules = patterns(config.modules);
	const unit = patterns(config.tests?.unit);
	const integration = patterns(config.tests?.integration);
	const runners = patterns(config.tests?.runners);
	const all = triggers(config.runEverything);
	const suite = triggers(config.runEveryIntegrationTest);
	const isModule = (file: string) => !/\.d\.[cm]?ts$/.test(file) && modules.matches(file);
	const excluded = (file: string) => all.excludes(file) || suite.excludes(file);
	function classify(file: string) {
		const role = !isModule(file) ? 'Asset' : unit.matches(file) ? 'UnitTest' : integration.matches(file) ? 'IntegrationTest' : 'Module';
		return [role, runners.matches(file), all.reason(file), suite.reason(file), excluded(file)] as const;
	}
	return { classify, isModule, runEverything: all.reason, excluded };
}

if (import.meta.main) {
	let classify: ReturnType<typeof classifier>['classify'] | undefined;
	// The caller waits for a reply before sending the next batch.
	let chunks: Uint8Array[] = [];
	for await (const chunk of Bun.stdin.stream()) {
		chunks.push(chunk);
		if (chunk.at(-1) !== 10) {
			continue;
		}
		const line = Buffer.concat(chunks).toString();
		chunks = [];
		if (classify) {
			const paths: string[] = JSON.parse(line);
			console.log(JSON.stringify(paths.map(classify)));
		} else {
			try {
				classify = classifier(JSON.parse(line)).classify;
				console.log('null');
			} catch (error) {
				if (!(error instanceof Error) || typeof error.cause !== 'string') {
					throw error;
				}
				console.log(JSON.stringify([error.message, error.cause]));
			}
		}
	}
}
