/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

import { downloadArtifact } from '@electron/get';
import { getVersion } from '@vswork/core/build/getVersion.ts';
import checksums from 'electron/checksums.json' with { type: 'json' };
import plist from 'plist';

import packageJson from '../../../package.json' with { type: 'json' };
import product from '../../../product.json' with { type: 'json' };
import { getElectronVersion } from './electronVersion.ts';
import { patchWindowsRuntime } from './win32Resources.ts';

type DarwinDocumentSuffix = 'document' | 'script' | 'file' | 'source code';
type DarwinDocumentType = {
    name: string;
    role: string;
    ostypes: string[];
    extensions: string[];
    iconFile: string;
    utis?: string[];
};

function isDocumentSuffix(str?: string): str is DarwinDocumentSuffix {
    return str === 'document' || str === 'script' || str === 'file' || str === 'source code';
}

const root = path.resolve(import.meta.dirname, '../../..');
const commit = getVersion(root);
function createTemplate(input: string): (params: Record<string, string>) => string {
    return (params: Record<string, string>) => {
        return input.replace(/<%=\s*([^\s]+)\s*%>/g, (match, key: string) => {
            return params[key] || match;
        });
    };
}

const darwinCreditsTemplate =
    'darwinCredits' in product &&
    typeof product.darwinCredits === 'string' &&
    product.darwinCredits &&
    createTemplate(fs.readFileSync(path.join(root, product.darwinCredits), 'utf8'));

/**
 * Generate a `DarwinDocumentType` given a list of file extensions, an icon name, and an optional suffix or file type name.
 * @param extensions A list of file extensions, such as `['bat', 'cmd']`
 * @param icon A sentence-cased file type name that matches the lowercase name of a darwin icon resource.
 * For example, `'HTML'` instead of `'html'`, or `'Java'` instead of `'java'`.
 * This parameter is lowercased before it is used to reference an icon file.
 * @param nameOrSuffix An optional suffix or a string to use as the file type. If a suffix is provided,
 * it is used with the icon parameter to generate a file type string. If nothing is provided,
 * `'document'` is used with the icon parameter to generate file type string.
 *
 * For example, if you call `darwinBundleDocumentType(..., 'HTML')`, the resulting file type is `"HTML document"`,
 * and the `'html'` darwin icon is used.
 *
 * If you call `darwinBundleDocumentType(..., 'Javascript', 'file')`, the resulting file type is `"Javascript file"`.
 * and the `'javascript'` darwin icon is used.
 *
 * If you call `darwinBundleDocumentType(..., 'bat', 'Windows command script')`, the file type is `"Windows command script"`,
 * and the `'bat'` darwin icon is used.
 */
function darwinBundleDocumentType(
    extensions: string[],
    icon: string,
    nameOrSuffix?: string,
    utis?: string[]
): DarwinDocumentType {
    // If given a suffix, generate a name from it. If not given anything, default to 'document'
    if (isDocumentSuffix(nameOrSuffix) || !nameOrSuffix) {
        nameOrSuffix = icon.charAt(0).toUpperCase() + icon.slice(1) + ' ' + (nameOrSuffix ?? 'document');
    }

    return {
        name: nameOrSuffix,
        role: 'Editor',
        ostypes: ['TEXT', 'utxt', 'TUTX', '****'],
        extensions,
        iconFile: 'src/desktop/resources/darwin/' + icon.toLowerCase() + '.icns',
        utis
    };
}

/**
 * Generate several `DarwinDocumentType`s with unique names and a shared icon.
 * @param types A map of file type names to their associated file extensions.
 * @param icon A darwin icon resource to use. For example, `'HTML'` would refer to `src/desktop/resources/darwin/html.icns`
 *
 * Examples:
 * ```
 * darwinBundleDocumentTypes({ 'C header file': 'h', 'C source code': 'c' },'c')
 * darwinBundleDocumentTypes({ 'React source code': ['jsx', 'tsx'] }, 'react')
 * ```
 */
function darwinBundleDocumentTypes(types: { [name: string]: string | string[] }, icon: string): DarwinDocumentType[] {
    return Object.keys(types).map((name: string): DarwinDocumentType => {
        const extensions = types[name];
        return {
            name,
            role: 'Editor',
            ostypes: ['TEXT', 'utxt', 'TUTX', '****'],
            extensions: Array.isArray(extensions) ? extensions : [extensions],
            iconFile: 'src/desktop/resources/darwin/' + icon + '.icns'
        };
    });
}

const electronVersion = getElectronVersion();

const config = {
    copyright: 'Copyright (C) 2026 Microsoft. All rights reserved',
    darwinIcon: 'src/desktop/resources/darwin/code.icns',
    darwinBundleIdentifier: product.darwinBundleIdentifier,
    darwinApplicationCategoryType: 'public.app-category.developer-tools',
    darwinHelpBookFolder: 'VS Code HelpBook',
    darwinHelpBookName: 'VS Code HelpBook',
    darwinBundleDocumentTypes: [
        ...darwinBundleDocumentTypes({ 'C header file': 'h', 'C source code': 'c' }, 'c'),
        ...darwinBundleDocumentTypes(
            { 'Git configuration file': ['gitattributes', 'gitconfig', 'gitignore'] },
            'config'
        ),
        ...darwinBundleDocumentTypes(
            { 'HTML template document': ['asp', 'aspx', 'cshtml', 'jshtm', 'jsp', 'phtml', 'shtml'] },
            'html'
        ),
        darwinBundleDocumentType(['bat', 'cmd'], 'bat', 'Windows command script'),
        darwinBundleDocumentType(['bowerrc'], 'Bower'),
        darwinBundleDocumentType(['config', 'editorconfig', 'ini', 'cfg'], 'config', 'Configuration file'),
        darwinBundleDocumentType(['hh', 'hpp', 'hxx', 'h++'], 'cpp', 'C++ header file'),
        darwinBundleDocumentType(['cc', 'cpp', 'cxx', 'c++'], 'cpp', 'C++ source code'),
        darwinBundleDocumentType(['m'], 'default', 'Objective-C source code'),
        darwinBundleDocumentType(['mm'], 'cpp', 'Objective-C++ source code'),
        darwinBundleDocumentType(['cs', 'csx'], 'csharp', 'C# source code'),
        darwinBundleDocumentType(['css'], 'css', 'CSS'),
        darwinBundleDocumentType(['go'], 'go', 'Go source code'),
        darwinBundleDocumentType(['htm', 'html', 'xhtml'], 'HTML'),
        darwinBundleDocumentType(['jade'], 'Jade'),
        darwinBundleDocumentType(['jav', 'java'], 'Java'),
        darwinBundleDocumentType(['js', 'jscsrc', 'jshintrc', 'mjs', 'cjs'], 'Javascript', 'file'),
        darwinBundleDocumentType(['json'], 'JSON'),
        darwinBundleDocumentType(['less'], 'Less'),
        darwinBundleDocumentType(
            ['markdown', 'md', 'mdoc', 'mdown', 'mdtext', 'mdtxt', 'mdwn', 'mkd', 'mkdn'],
            'Markdown'
        ),
        darwinBundleDocumentType(['php'], 'PHP', 'source code'),
        darwinBundleDocumentType(['ps1', 'psd1', 'psm1'], 'Powershell', 'script'),
        darwinBundleDocumentType(['py', 'pyi'], 'Python', 'script'),
        darwinBundleDocumentType(['gemspec', 'rb', 'erb'], 'Ruby', 'source code'),
        darwinBundleDocumentType(['scss', 'sass'], 'SASS', 'file'),
        darwinBundleDocumentType(['sql'], 'SQL', 'script'),
        darwinBundleDocumentType(['ts'], 'TypeScript', 'file'),
        darwinBundleDocumentType(['tsx', 'jsx'], 'React', 'source code'),
        darwinBundleDocumentType(['vue'], 'Vue', 'source code'),
        darwinBundleDocumentType(['ascx', 'csproj', 'dtd', 'plist', 'wxi', 'wxl', 'wxs', 'xml', 'xaml'], 'XML'),
        darwinBundleDocumentType(['eyaml', 'eyml', 'yaml', 'yml'], 'YAML'),
        darwinBundleDocumentType(
            [
                'bash',
                'bash_login',
                'bash_logout',
                'bash_profile',
                'bashrc',
                'profile',
                'rhistory',
                'rprofile',
                'sh',
                'zlogin',
                'zlogout',
                'zprofile',
                'zsh',
                'zshenv',
                'zshrc'
            ],
            'Shell',
            'script'
        ),
        // Default icon with specified names
        ...darwinBundleDocumentTypes(
            {
                'Clojure source code': ['clj', 'cljs', 'cljx', 'clojure'],
                'VS Code workspace file': 'code-workspace',
                'CoffeeScript source code': 'coffee',
                'Comma Separated Values': 'csv',
                'CMake script': 'cmake',
                'Dart script': 'dart',
                'Diff file': 'diff',
                Dockerfile: 'dockerfile',
                'Gradle file': 'gradle',
                'Groovy script': 'groovy',
                Makefile: ['makefile', 'mk'],
                'Lua script': 'lua',
                'Pug document': 'pug',
                Jupyter: 'ipynb',
                Lockfile: 'lock',
                'Log file': 'log',
                'Plain Text File': 'txt',
                'Xcode project file': 'xcodeproj',
                'Xcode workspace file': 'xcworkspace',
                'Visual Basic script': 'vb',
                'R source code': 'r',
                'Rust source code': 'rs',
                'Restructured Text document': 'rst',
                'LaTeX document': ['tex', 'cls'],
                'F# source code': 'fs',
                'F# signature file': 'fsi',
                'F# script': ['fsx', 'fsscript'],
                'SVG document': ['svg'],
                'TOML document': 'toml',
                'Swift source code': 'swift'
            },
            'default'
        ),
        // Default icon with default name
        darwinBundleDocumentType(
            [
                'containerfile',
                'ctp',
                'dot',
                'edn',
                'handlebars',
                'hbs',
                'ml',
                'mli',
                'pl',
                'pl6',
                'pm',
                'pm6',
                'pod',
                'pp',
                'properties',
                'psgi',
                'rt',
                't'
            ],
            'default',
            product.nameLong + ' document'
        ),
        // Folder support ()
        darwinBundleDocumentType([], 'default', 'Folder', ['public.folder'])
    ],
    darwinBundleURLTypes: [{ role: 'Viewer', name: product.nameLong, urlSchemes: [product.urlProtocol] }],
    darwinCredits: darwinCreditsTemplate
        ? Buffer.from(darwinCreditsTemplate({ commit: commit ?? '', date: new Date().toISOString() }))
        : undefined
};

async function extractElectron(destination: string, platform: string, arch: string) {
    const archive = await downloadArtifact({
        artifactName: 'electron',
        version: electronVersion,
        platform,
        arch: arch === 'armhf' ? 'armv7l' : arch,
        checksums
    });
    await new Bun.Archive(Bun.file(archive)).extract(destination);
}

async function patchMacBundle(destination: string, version: string, development: boolean) {
    const { rename, copyFile, rm, readdir, readFile, writeFile } = fs.promises;
    const contents = path.join(destination, 'Electron.app/Contents');
    const resources = path.join(contents, 'Resources');
    const frameworks = path.join(contents, 'Frameworks');
    const name = product.nameShort;
    const infoPath = path.join(contents, 'Info.plist');
    const info = plist.parse(await readFile(infoPath, 'utf8')) as plist.PlistObject;
    const documentTypes: plist.PlistArray = Array.isArray(info.CFBundleDocumentTypes) ? info.CFBundleDocumentTypes : [];
    Object.assign(info, {
        CFBundleIdentifier: config.darwinBundleIdentifier,
        LSApplicationCategoryType: config.darwinApplicationCategoryType,
        CFBundleName: name,
        CFBundleDisplayName: name,
        CFBundleVersion: version,
        CFBundleShortVersionString: version,
        NSHumanReadableCopyright: config.copyright,
        CFBundleIconFile: `${name}.icns`,
        CFBundleExecutable: name,
        CFBundleHelpBookFolder: config.darwinHelpBookFolder,
        CFBundleHelpBookName: config.darwinHelpBookName,
        NSRequiresAquaSystemAppearance: false,
        CFBundleDocumentTypes: [
            ...documentTypes,
            ...config.darwinBundleDocumentTypes.map((type) => ({
                CFBundleTypeName: type.name,
                CFBundleTypeRole: type.role,
                CFBundleTypeOSTypes: type.ostypes,
                CFBundleTypeExtensions: type.extensions,
                CFBundleTypeIconFile: path.basename(type.iconFile),
                ...(type.utis && { LSItemContentTypes: type.utis })
            }))
        ],
        CFBundleURLTypes: config.darwinBundleURLTypes.map((type) => ({
            CFBundleTypeRole: type.role,
            CFBundleURLName: type.name,
            CFBundleURLSchemes: type.urlSchemes
        }))
    });
    await writeFile(infoPath, plist.build(info));
    for (const icon of new Set(config.darwinBundleDocumentTypes.map((type) => type.iconFile))) {
        await copyFile(path.join(root, icon), path.join(resources, path.basename(icon)));
    }
    await rm(path.join(resources, 'electron.icns'), { force: true });
    await copyFile(path.join(root, config.darwinIcon), path.join(resources, `${name}.icns`));
    if (config.darwinCredits) {
        await writeFile(path.join(resources, 'Credits.rtf'), config.darwinCredits);
    }
    await rename(path.join(destination, 'LICENSES.chromium.html'), path.join(resources, 'LICENSES.chromium.html'));
    await rename(path.join(contents, 'MacOS/Electron'), path.join(contents, 'MacOS', name));
    for (const helper of await readdir(frameworks)) {
        if (!/^Electron Helper( \(\w+\))?\.app$/.test(helper)) {
            continue;
        }
        const oldName = path.basename(helper, '.app');
        const newName = oldName.replace(/^Electron/, name);
        const dir = path.join(frameworks, helper, 'Contents');
        const file = path.join(dir, 'Info.plist');
        const metadata = { ...(plist.parse(await readFile(file, 'utf8')) as plist.PlistObject) };
        metadata.CFBundleIdentifier = `${config.darwinBundleIdentifier}.helper`;
        metadata.CFBundleName = metadata.CFBundleExecutable = newName;
        if (metadata.CFBundleDisplayName) {
            metadata.CFBundleDisplayName = newName;
        }
        await writeFile(file, plist.build(metadata));
        await rename(path.join(dir, 'MacOS', oldName), path.join(dir, 'MacOS', newName));
        await rename(path.join(frameworks, helper), path.join(frameworks, `${newName}.app`));
    }
    if (!development) {
        await rm(path.join(contents, 'Applications'), { recursive: true, force: true });
    }
    await rename(path.join(destination, 'Electron.app'), path.join(destination, `${product.nameLong}.app`));
}

export async function prepareElectron(
    destination: string,
    platform: string,
    arch: string,
    version: string,
    development = false
) {
    const folder = getVersionedResourcesFolder(platform, commit!);
    const runtime = path.join(destination, folder);
    await extractElectron(runtime, platform, arch);
    const { rename, rm, chmod } = fs.promises;
    let resources = 'resources';
    if (platform === 'darwin') {
        await patchMacBundle(runtime, version, development);
        resources = `${product.nameLong}.app/Contents/Resources`;
    } else if (platform === 'win32') {
        const exe = path.join(runtime, 'electron.exe');
        if (process.platform === 'win32') {
            await patchWindowsRuntime(runtime, version, product.nameLong, folder);
        }
        await rename(exe, path.join(destination, `${product.nameShort}.exe`));
        if (!development) {
            await rm(path.join(runtime, 'electron_proxy.exe'), { force: true });
        }
    } else {
        await rename(path.join(runtime, 'electron'), path.join(runtime, product.applicationName));
        await chmod(path.join(runtime, 'chrome-sandbox'), 0o4755);
    }
    if (!development) {
        await rm(path.join(runtime, resources, 'default_app.asar'), { force: true });
        if (!folder) {
            await rm(path.join(runtime, 'LICENSE'), { force: true });
            await rm(path.join(runtime, 'version'), { force: true });
        }
    }
    return path.join(folder, resources, 'app');
}

if (import.meta.main) {
    const destination = path.join(root, '.build/electron');
    await fs.promises.rm(destination, { recursive: true, force: true, maxRetries: 5 });
    await prepareElectron(destination, process.platform, process.argv[2] || process.arch, packageJson.version, true);
}

export function getVersionedResourcesFolder(platform: string, commit: string): string {
    return platform === 'win32' && 'win32VersionedUpdate' in product && product.win32VersionedUpdate
        ? commit.slice(0, 10)
        : '';
}
