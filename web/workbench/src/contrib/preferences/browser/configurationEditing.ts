/* SPDX-License-Identifier: MIT */

import { findNodeAtLocation, getLocation, parseTree } from '@vswork/core/common/json.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { basename } from '@vswork/core/common/resources.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { CompletionItemKind, SymbolKind } from '@vswork/editor/common/languages.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { Extensions, IJSONContributionRegistry } from '@vswork/platform/jsonschemas/common/jsonContributionRegistry.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IUserDataProfileService } from '../../../services/userDataProfile/common/userDataProfile.js';
import { completionSpan } from '../common/configurationCompletion.js';

const variables = [
    'workspaceFolder', 'workspaceFolderBasename', 'fileWorkspaceFolderBasename', 'relativeFile', 'relativeFileDirname',
    'file', 'cwd', 'lineNumber', 'selectedText', 'fileDirname', 'fileDirnameBasename', 'fileExtname', 'fileBasename',
    'fileBasenameNoExtension', 'defaultBuildTask', 'pathSeparator', 'extensionInstallFolder:'
];
const windowTitle = [
    'activeEditorShort', 'activeEditorMedium', 'activeEditorLong', 'activeEditorLanguageId', 'activeFolderShort',
    'activeFolderMedium', 'activeFolderLong', 'rootName', 'rootNameShort', 'rootPath', 'profileName', 'folderName',
    'folderPath', 'appName', 'remoteName', 'dirty', 'focusedView', 'separator', 'activeRepositoryName',
    'activeRepositoryBranchName', 'activeEditorState'
];

class ConfigurationEditing extends Disposable {
    constructor(
        @ILanguageFeaturesService features: ILanguageFeaturesService,
        @ILanguageService languages: ILanguageService,
        @IUserDataProfileService profiles: IUserDataProfileService
    ) {
        super();
        const schemas = Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution);
        for (const [pattern, schema] of Object.entries({
            '**/*.code-workspace': 'workspaceConfig',
            '**/argv.json': 'argv',
            '**/.vscode/settings.json': 'settings/folder',
            '**/.vscode/launch.json': 'launch',
            '**/.vscode/tasks.json': 'tasks',
            '**/.vscode/extensions.json': 'extensions',
            '**/.vscode/mcp.json': 'mcp',
            '**/*language-configuration.json': 'language-configuration',
            '**/*color-theme.json': 'color-theme',
            '**/*product-icon-theme.json': 'product-icon-theme',
            '**/*icon-theme.json': 'icon-theme',
            '!*product-icon-theme.json': 'icon-theme',
            'vscode://defaultsettings/keybindings.json': 'keybindings',
            'vscode://defaultsettings/*.json': 'settings/default'
        })) {
            this._register(schemas.registerSchemaAssociation('vscode://schemas/' + schema, pattern));
        }
        const profile = profiles.currentProfile;
        for (const [resource, schema] of [
            [profile.settingsResource, profile.isDefault ? 'settings/user' : 'settings/profile'],
            [profile.keybindingsResource, 'keybindings'],
            [profile.tasksResource, 'tasks']
        ] as const) {
            this._register(schemas.registerSchemaAssociation('vscode://schemas/' + schema, resource.toString()));
        }
        const patterns = ['launch.json', 'tasks.json', '*.code-workspace', 'keybindings.json', 'package.json', 'settings.json'];
        this._register(features.completionProvider.register(patterns.map(file => ({ pattern: '**/' + file })), {
            _debugDisplayName: 'configurationEditing',
            triggerCharacters: ['$'],
            provideCompletionItems(model, position) {
                const file = basename(model.uri);
                const offset = model.getOffsetAt(position);
                const location = getLocation(model.getValue(), offset);
                const node = location.previousNode;
                const [key] = location.path;
                const inside = node?.type === 'string' && offset > node.offset && offset < node.offset + node.length;
                const line = model.getLineContent(position.lineNumber);
                const prefix = line.slice(0, position.column - 1);
                let labels: string[];
                let kind: Parameters<typeof completionSpan>[2];
                const settings = file === 'settings.json';
                if (settings && !node && !location.isAtPropertyKey && location.path.length === 1) {
                    const values = key === 'window.title' ? windowTitle.map(name => '${' + name + '}')
                        : key === 'files.defaultLanguage' ? [...languages.getRegisteredLanguageIds(), '${activeEditorLanguage}'] : [];
                    const range = Range.fromPositions(position);
                    return { suggestions: values.map(value => ({
                        label: JSON.stringify(value), insertText: JSON.stringify(value), kind: CompletionItemKind.Value, range
                    })) };
                }
                if (settings && location.isAtPropertyKey && location.path.length === 2 && !inside) {
                    const entries = key === 'files.associations' ? ['"*.txt": "plaintext"', '"/src/*.js": "javascript"']
                        : ['files.exclude', 'search.exclude', 'explorer.autoRevealExclude'].includes(String(key))
                            ? ['"**/*.log": true', '"**/build": true', '"**/*.js": { "when": "$(basename).ts" }']
                            : key === 'remote.portsAttributes' ? ['"3000": { "onAutoForward": "openPreview" }', '"5000-6000": { "onAutoForward": "ignore" }'] : [];
                    return { suggestions: entries.map(label => ({
                        label, insertText: label, kind: CompletionItemKind.Property, range: Range.fromPositions(position)
                    })) };
                }
                if (file === 'settings.json' && location.isAtPropertyKey && location.path.length === 1 && inside && /\[[^\]]*$/.test(prefix)) {
                    labels = languages.getRegisteredLanguageIds().map(id => `[${id}]`);
                    kind = 'override';
                } else if (location.isAtPropertyKey || !inside) {
                    return;
                } else if (file === 'keybindings.json' || file === 'package.json') {
                    if (location.path.at(-1) !== 'when' || (file === 'package.json' && key !== 'contributes')) return;
                    labels = Array.from(RawContextKey.all(), item => item.key);
                    kind = 'context';
                } else if (file === 'settings.json' && (key === 'files.defaultLanguage' || key === 'files.associations')) {
                    labels = languages.getRegisteredLanguageIds();
                    if (key === 'files.defaultLanguage') labels = [...labels, '${activeEditorLanguage}'];
                    kind = 'language';
                } else {
                    if (file.endsWith('.code-workspace') && key !== 'launch' && key !== 'tasks') return;
                    let names = variables;
                    if (file === 'settings.json') {
                        if (key === 'window.title') names = windowTitle;
                        else if (key === 'workbench.editor.customLabels.patterns') names = ['dirname', 'filename', 'extname'];
                        else return;
                    }
                    labels = names.map(name => '${' + name + '}');
                    kind = 'variable';
                }
                const { start, end } = completionSpan(line, position.column - 1, kind);
                const range = new Range(position.lineNumber, start + 1, position.lineNumber, end + 1);
                return { suggestions: labels.map(label => ({ label, insertText: label, kind: CompletionItemKind.Value, range })) };
            }
        }));
        this._register(features.documentSymbolProvider.register({ pattern: '**/launch.json' }, {
            provideDocumentSymbols(model) {
                const tree = parseTree(model.getValue());
                const symbols = [];
                for (const key of ['configurations', 'compounds']) {
                    for (const node of findNodeAtLocation(tree, [key])?.children ?? []) {
                        const name = findNodeAtLocation(node, ['name']);
                        if (typeof name?.value !== 'string') continue;
                        symbols.push({
                            name: name.value, detail: '', tags: [], kind: SymbolKind.Object,
                            range: Range.fromPositions(model.getPositionAt(node.offset), model.getPositionAt(node.offset + node.length)),
                            selectionRange: Range.fromPositions(model.getPositionAt(name.offset), model.getPositionAt(name.offset + name.length))
                        });
                    }
                }
                return symbols;
            }
        }));
    }
}

registerWorkbenchContribution2('workbench.configurationEditing', ConfigurationEditing, WorkbenchPhase.BlockRestore);
