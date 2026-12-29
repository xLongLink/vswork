/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '../../../../src/browser/parts/media/editorPart.css';
import { $, append, Dimension } from '@vswork/core/browser/dom.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Event } from '@vswork/core/common/event.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ITextResourceConfigurationService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { IMenuService } from '@vswork/platform/actions/common/actions.js';
import { MenuService } from '@vswork/platform/actions/common/menuService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IEditorProgressService } from '@vswork/platform/progress/common/progress.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { INotebookEditorService } from '@vswork/workbench/contrib/notebook/browser/services/notebookEditorService.js';
import { IReplaceService } from '@vswork/workbench/contrib/search/browser/replace.js';
import { INotebookSearchService } from '@vswork/workbench/contrib/search/common/notebookSearch.js';
import { SearchEditorScheme } from '@vswork/workbench/contrib/searchEditor/browser/constants.js';
import { SearchEditor } from '@vswork/workbench/contrib/searchEditor/browser/searchEditor.js';
import { getOrMakeSearchEditorInput } from '@vswork/workbench/contrib/searchEditor/browser/searchEditorInput.js';
import { NEW_FILE_TAB_COMMAND_ID } from '@vswork/workbench/contrib/sessions/common/sessionCommands.js';
import { IEditorGroupsService } from '@vswork/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@vswork/workbench/services/editor/common/editorService.js';
import { IPathService } from '@vswork/workbench/services/path/common/pathService.js';
import { ISearchService } from '@vswork/workbench/services/search/common/search.js';
import { ITextFileService } from '@vswork/workbench/services/textfile/common/textfiles.js';
import { IWorkingCopyBackupService } from '@vswork/workbench/services/workingCopy/common/workingCopyBackup.js';
import { IWorkingCopyService } from '@vswork/workbench/services/workingCopy/common/workingCopyService.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    defineComponentFixture,
    defineThemedFixtureGroup,
    registerWorkbenchServices
} from '@vswork/workbench/tests/browser/componentFixtures/fixtureUtils.js';
import {
    TestEditorGroupsService,
    TestEditorGroupView,
    TestEditorService,
    TestPathService,
    TestTextResourceConfigurationService,
    TestWorkingCopyService
} from '@vswork/workbench/tests/browser/workbenchTestServices.js';
import { TestFileService } from '@vswork/workbench/tests/common/workbenchTestServices.js';

import {
    RUN_EMPTY_SEARCH_COMMAND_ID,
    SearchEditorEmptyStateContribution
} from '../../../../src/contrib/search/browser/searchEditorEmptyState.contribution.js';
import { FixtureKeybindingService } from '../../../browser/addTabFixtureUtils.js';

let modelCounter = 0;

async function renderSearchEditor(
    { container, disposableStore, theme }: ComponentFixtureContext,
    compact: boolean,
    results?: string,
    width = 600,
    query = '',
    minimap = false
): Promise<void> {
    const height = results === undefined ? 200 : 400;
    container.style.width = `${width}px`;
    container.style.height = `${height}px`;
    container.classList.add('agent-sessions-workbench', 'dock-detail-panel');

    const part = append(container, $('.part.editor'));
    part.style.backgroundColor = 'var(--vscode-editor-background)';
    const groupContainer = append(part, $('.editor-group-container'));
    groupContainer.classList.toggle('editor-tabs-compact-height', compact);
    const group = new TestEditorGroupView(1);
    const configurationService = new TestConfigurationService({
        editor: { minimap: { enabled: minimap } },
        search: { searchOnType: false, searchEditor: { defaultNumberOfContextLines: 1 } }
    });
    const instantiationService = createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: (reg) => {
            registerWorkbenchServices(reg);
            reg.define(IMenuService, MenuService);
            reg.defineInstance(
                IContextKeyService,
                new (class extends MockContextKeyService {
                    override contextMatchesRules(): boolean {
                        return true;
                    }
                })()
            );
            reg.defineInstance(
                IKeybindingService,
                new FixtureKeybindingService([
                    {
                        id: RUN_EMPTY_SEARCH_COMMAND_ID,
                        title: 'Run Search',
                        icon: Codicon.search,
                        keybinding: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyR
                    },
                    {
                        id: NEW_FILE_TAB_COMMAND_ID,
                        title: 'Open Files',
                        icon: Codicon.files,
                        keybinding: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyE
                    }
                ])
            );
            reg.defineInstance(IConfigurationService, configurationService);
            reg.defineInstance(
                ITextResourceConfigurationService,
                new TestTextResourceConfigurationService(configurationService)
            );
            reg.defineInstance(IEditorGroupsService, new TestEditorGroupsService([group]));
            reg.define(IEditorService, TestEditorService);
            reg.define(IFileService, TestFileService);
            reg.define(IUriIdentityService, UriIdentityService);
            reg.define(IWorkingCopyService, TestWorkingCopyService);
            reg.define(IPathService, TestPathService);
            reg.defineInstance(ITextFileService, new (class extends mock<ITextFileService>() {})());
            reg.defineInstance(IFileDialogService, new (class extends mock<IFileDialogService>() {})());
            reg.definePartialInstance(IWorkingCopyBackupService, { resolve: () => Promise.resolve(undefined) });
            reg.defineInstance(IEditorProgressService, new (class extends mock<IEditorProgressService>() {})());
            reg.defineInstance(ISearchService, new (class extends mock<ISearchService>() {})());
            reg.defineInstance(INotebookSearchService, new (class extends mock<INotebookSearchService>() {})());
            reg.defineInstance(IReplaceService, new (class extends mock<IReplaceService>() {})());
            reg.definePartialInstance(INotebookEditorService, { onDidAddNotebookEditor: Event.None });
        }
    });
    const editor = disposableStore.add(instantiationService.createInstance(SearchEditor, group));
    editor.create(groupContainer);
    if (results !== undefined) {
        const input = disposableStore.add(
            instantiationService.invokeFunction(getOrMakeSearchEditorInput, {
                from: 'rawData',
                resultsContents: results,
                config: { query },
                modelUri: URI.from({ scheme: SearchEditorScheme, fragment: `fixture-${modelCounter++}` })
            })
        );
        await editor.setInput(input, { preserveFocus: true }, { newInGroup: true }, CancellationToken.None);
        editor.getControl().getContribution(SearchEditorEmptyStateContribution.ID);
    }
    editor.layout(new Dimension(width, height));
}

export default defineThemedFixtureGroup(
    { path: 'sessions/' },
    {
        Default: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast'],
            expectedVisualDescriptions: [
                'The search input and context controls have visible breathing room above and below them, separating the controls from the horizontal results separator.'
            ],
            render: (context) => renderSearchEditor(context, false)
        }),
        Compact: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast'],
            expectedVisualDescriptions: [
                'With compact editor tabs, the full-height search controls retain the same vertical breathing room and separation from the results separator as with default editor tabs.'
            ],
            render: (context) => renderSearchEditor(context, true)
        }),
        Empty: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            expectedVisualDescriptions: [
                'Run Search aligns vertically with the main empty panel first action. A plain search field sits above the buttons, followed by Open Files, without case, word, regex, context-line, or search-details controls.'
            ],
            render: (context) => renderSearchEditor(context, false, '')
        }),
        EmptyCompact: defineComponentFixture({
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (context) => renderSearchEditor(context, true, '')
        }),
        EmptyWithMinimap: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            expectedVisualDescriptions: [
                'All shortcut chips remain fully visible and unobstructed even with the editor minimap enabled.'
            ],
            render: (context) => renderSearchEditor(context, false, '', 600, '', true)
        }),
        EmptyNarrow: defineComponentFixture({
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (context) => renderSearchEditor(context, false, '', 240)
        }),
        Results: defineComponentFixture({
            render: (context) =>
                renderSearchEditor(
                    context,
                    false,
                    '1 result - 1 file\n\nsrc/app.ts:\n  1: const message = "Hello";',
                    600,
                    'Hello'
                )
        }),
        NoResults: defineComponentFixture({
            render: (context) => renderSearchEditor(context, false, 'No Results\n', 600, 'missing')
        }),
        RestoredQuery: defineComponentFixture({
            render: (context) => renderSearchEditor(context, false, '', 600, 'Hello')
        })
    }
);
