/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'node:fs';
import path from 'node:path';

const upstreamSpecs = [
    'basename',
    'cat',
    'chmod',
    'chown',
    'clear',
    'cp',
    'curl',
    'cut',
    'date',
    'dd',
    'df',
    'diff',
    'dig',
    'dirname',
    'du',
    'echo',
    'env',
    'export',
    'fdisk',
    'find',
    'fmt',
    'fold',
    'grep',
    'head',
    'htop',
    'id',
    'jq',
    'kill',
    'killall',
    'less',
    'ln',
    'ls',
    'lsblk',
    'lsof',
    'mkdir',
    'more',
    'mount',
    'mv',
    'nl',
    'od',
    'paste',
    'ping',
    'pkill',
    'ps',
    'pwd',
    'readlink',
    'rm',
    'rmdir',
    'rsync',
    'scp',
    'sed',
    'seq',
    'shred',
    'sort',
    'source',
    'split',
    'stat',
    'su',
    'sudo',
    'tac',
    'tail',
    'tar',
    'tee',
    'time',
    'top',
    'touch',
    'tr',
    'traceroute',
    'tree',
    'truncate',
    'uname',
    'uniq',
    'unzip',
    'wc',
    'wget',
    'where',
    'whereis',
    'which',
    'who',
    'xargs',
    'xxd',
    'zip',

    // OS package management
    'apt',
    'brew',

    // Editors
    'nano',
    'vim',

    // Shells
    'ssh',

    // Android
    'adb',

    // Docker
    'docker',
    'docker-compose',

    // Dotnet
    'dotnet',

    // Go
    'go',

    // JavaScript / TypeScript
    'node',
    'nvm',
    'yo',

    // Python
    'python',
    'python3',
    'ruff',

    // Ruby
    'bundle',
    'ruby',

    // Rust
    'cargo'
];

const extRoot = path.resolve(import.meta.dirname, '..');
type Replacement = [string, string];
const replaceStrings: Replacement[] = [
    [
        'import { filepaths } from "@fig/autocomplete-generators";',
        "import { filepaths } from '../../helpers/filepaths';"
    ],
    [
        'import { filepaths, keyValue } from "@fig/autocomplete-generators";',
        "import { filepaths } from '../../helpers/filepaths';\nimport { keyValue } from '../../helpers/keyvalue';"
    ]
];

const specSpecificReplaceStrings = new Map<string, Replacement[]>([
    ['cargo', [['\tconsole.log(rootManifestPath);', '']]],
    ['docker', [['console.error(error);', 'console.error(error); return null!;']]],
    [
        'dotnet',
        [
            ['.match(argRegex)', '.match(argRegex)!'],
            ['"https://upload.wikimedia.org/wikipedia/commons/7/7d/Microsoft_.NET_logo.svg";', 'undefined;']
        ]
    ],
    [
        'gh',
        [
            ['const parts = elm.match(/\\S+/g);', 'const parts = elm.match(/\\S+/g)!;'],
            ['description: repo.description,', 'description: repo.description ?? undefined,'],
            ['icon: "fig://icon?type=git"', 'icon: "vscode://icon?type=11"']
        ]
    ],
    [
        'git',
        [
            [
                'import { ai } from "@fig/autocomplete-generators";',
                'function ai(...args: any[]): undefined { return undefined; }'
            ],
            ['prompt: async ({ executeCommand }) => {', 'prompt: async ({ executeCommand }: any) => {'],
            ['message: async ({ executeCommand }) =>', 'message: async ({ executeCommand }: any) =>']
        ]
    ],
    ['yo', [['icon: "https://avatars.githubusercontent.com/u/1714870?v=4",', 'icon: undefined,']]]
]);

for (const spec of upstreamSpecs) {
    const source = path.join(extRoot, `third_party/autocomplete/src/${spec}.ts`);
    const destination = path.join(extRoot, `src/completions/upstream/${spec}.ts`);
    let content = fs.readFileSync(source, 'utf8');
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    for (const [search, replacement] of replaceStrings) {
        content = content.replaceAll(search, replacement.replaceAll('\n', eol));
    }
    content = content.replace(/^(?: {2}){1,20}/gm, (spaces) => '\t'.repeat(spaces.length / 2));
    for (const [search, replacement] of specSpecificReplaceStrings.get(spec) ?? []) {
        content = content.replaceAll(search, replacement.replaceAll('\n', eol));
    }
    fs.writeFileSync(destination, content);
}

// Generate upstreamSpecs.ts with re-exports
function specToExportName(spec: string) {
    return spec.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function specToReExport(spec: string) {
    return `export { default as ${specToExportName(spec)} } from './completions/upstream/${spec}';`;
}

const copyright = `/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/`;

const lines = [
    copyright,
    '',
    '// This file is generated by scripts/update-specs.mts',
    ...upstreamSpecs.map(specToReExport),
    ''
];
fs.writeFileSync(path.join(extRoot, 'src/upstreamSpecs.ts'), lines.join('\n'));
