/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

import {
    buildCdnUrlTemplate,
    getPinnedRuntimeIntegrityByTarget,
    getRuntimeVersion,
    type IDictationRuntimeResult,
    KNOWN_VSCODE_PLATFORMS,
    parseFlags,
    shouldStampRuntime
} from './common.ts';

const SCRIPT = 'produce.ts';

interface IProduceArgs {
    readonly vscodePlatform: string;
    readonly arch: string;
    readonly resultsFile: string;
}

function main(): void {
    const args = parseArgs();

    const version = getRuntimeVersion();
    const integrityByTarget = getPinnedRuntimeIntegrityByTarget();

    if (!shouldStampRuntime(args.vscodePlatform, args.arch)) {
        console.log(
            `[${SCRIPT}] ${args.vscodePlatform}/${args.arch} cannot host dictation; product.json ships without dictationRuntime.`
        );
        return;
    }

    const result: IDictationRuntimeResult = { version, urlTemplate: buildCdnUrlTemplate(version), integrityByTarget };
    fs.mkdirSync(path.dirname(args.resultsFile), { recursive: true });
    fs.writeFileSync(args.resultsFile, JSON.stringify(result, null, 2) + '\n');
    console.log(`[${SCRIPT}] Wrote dictationRuntime entry to ${args.resultsFile}`);
}

function parseArgs(): IProduceArgs {
    const flags = parseFlags(process.argv.slice(2));
    const vscodePlatform = flags.get('vscode-platform');
    if (!vscodePlatform || !KNOWN_VSCODE_PLATFORMS.has(vscodePlatform)) {
        throw new Error(
            `--vscode-platform must be one of ${[...KNOWN_VSCODE_PLATFORMS].join(', ')}; got '${vscodePlatform}'`
        );
    }
    const arch = flags.get('arch');
    if (!arch) {
        throw new Error('--arch=<arch> is required');
    }
    const resultsFile =
        process.env.DICTATION_RUNTIME_RESULTS_FILE ??
        path.resolve(process.cwd(), '.build', 'dictation-runtime', `${vscodePlatform}-${arch}.json`);
    return { vscodePlatform, arch, resultsFile };
}

try {
    main();
} catch (err) {
    console.error(err);
    process.exit(1);
}
