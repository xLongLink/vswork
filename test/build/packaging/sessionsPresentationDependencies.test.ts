/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import fs from 'fs';
import { suite, test } from 'node:test';
import path from 'path';

import ts from 'typescript';

import { scanDependencies } from '../../../src/editor/build/scanDependencies.ts';
import { getResourcePaths } from '../../../src/workbench/build/resources.ts';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');
const dependenciesByFile = new Map<string, readonly string[]>();
const sourceFilesByFile = new Map<string, ts.SourceFile>();
const defaultRepositoryPicker = 'src/workbench/src/contrib/sessions/browser/defaultSessionRepositoryPicker.ts';
const mobileRepositoryPicker = 'src/sessions/src/contrib/mobile/browser/mobileRepositoryPicker.ts';
const defaultChatPresentation = 'src/workbench/src/contrib/chat/browser/chatDefaultPresentation.contribution.ts';
const defaultEditPresentation =
    'src/workbench/src/contrib/chat/browser/widget/chatContentParts/defaultChatEditPresentation.ts';
const defaultListPresentation = 'src/workbench/src/contrib/sessions/browser/defaultSessionsListPresentation.ts';
const mobilePresentationRoot = 'src/sessions/src/contrib/mobile/browser/';
const defaultSessionsRegistrations = 'src/sessions/src/services/sessions/browser/sessionsServices.registration.ts';
const coreSessionsRegistrations = 'src/sessions/src/services/sessions/browser/sessionsCoreServices.registration.ts';
const defaultNewSessionPresentation = [
    'src/workbench/src/contrib/sessions/browser/chat/defaultNewSessionPresentation.ts',
    'src/workbench/src/contrib/sessions/browser/chat/sessionOptionsRow.ts',
    'src/workbench/src/contrib/sessions/browser/chat/iconOnlySessionPickers.ts',
    'src/workbench/src/contrib/sessions/browser/chat/media/defaultNewSessionPresentation.css',
    'src/sessions/src/browser/parts/mobile/defaultNewSessionPresentation.css'
];
const mobileNewSessionPresentation = [
    'src/sessions/src/contrib/mobile/browser/mobileNewSessionPresentation.ts',
    'src/sessions/src/contrib/mobile/browser/media/mobileNewSessionPresentation.css'
];
/** Services injected by mobile-reachable code whose users the phone never creates, so it leaves them unregistered. */
const servicesMobileNeverCreates: Record<string, string> = {
    IDiffEditorCommandsService: 'Used only by diff editor commands; the phone opens no diff editor.',
    IDiffEditorOptionsService: 'Used by the session changes editor, which only the desktop layout opens.',
    IExtensionRecommendationsService: 'Used by extension widgets and actions, which the phone never shows.',
    IInteractiveHistoryService: 'Used by the interactive window editor, which the phone never opens.',
    INotebookCellOutlineDataSourceFactory: 'Used by notebook outline and sticky scroll, which the phone never shows.',
    INotebookOutlineEntryFactory: 'Used by the notebook outline, which the phone never shows.',
    INotebookSearchService: 'Used by the search view model, which the phone never shows.',
    IPinnedCanvasService:
        'Used by a sessions list action whose when clause requires a pinned canvas, which the phone cannot create.',
    IReplaceService: 'Used by the search view and its results, which the phone never shows.',
    ISearchHistoryService: 'Used by the search view and its actions, which the phone never shows.',
    IWorkbenchIssueService: 'Used by an extension install failure action, which the phone never shows.'
};
const chatBackgroundPresentation = [
    'src/sessions/src/contrib/chat/browser/chatBackground.contribution.ts',
    'src/sessions/src/contrib/chat/browser/getThemeColorsTool.ts',
    'src/workbench/src/contrib/sessions/browser/chat/defaultChatViewFactory.ts',
    'src/workbench/src/contrib/sessions/browser/chatBackgroundActions.ts',
    'src/workbench/src/contrib/sessions/browser/chatBackgroundTint.ts',
    'src/workbench/src/contrib/sessions/browser/chatBackgroundService.ts',
    'src/workbench/src/contrib/sessions/browser/chatBackgroundRenderer.ts',
    'src/workbench/src/contrib/sessions/browser/sessionsChatSurface.ts',
    'src/workbench/src/contrib/sessions/browser/media/chatBackground.css'
];

suite('Sessions presentation entry isolation', () => {
    for (const entry of ['src/sessions/src/sessions.web.main.ts', 'src/sessions/src/agents.web.mobile.main.ts']) {
        test(`${entry} reaches only its own new-session presentation and styles`, () => {
            const dependencies = collectSourceDependencies(entry);
            assert.deepStrictEqual(
                [...defaultNewSessionPresentation, ...mobileNewSessionPresentation].filter((file) =>
                    dependencies.has(file)
                ),
                entry.includes('.mobile.') ? mobileNewSessionPresentation : defaultNewSessionPresentation
            );
        });

        test(`${entry} registers only its own session repository picker implementation`, () => {
            const mobile = entry.includes('.mobile.');
            const dependencies = collectSourceDependencies(entry);
            const registrations = getSingletonRegistrations(
                mobile ? 'src/sessions/src/contrib/mobile/browser/mobile.contribution.ts' : defaultSessionsRegistrations
            );
            assert.deepStrictEqual(
                {
                    implementations: [defaultRepositoryPicker, mobileRepositoryPicker].filter((file) =>
                        dependencies.has(file)
                    ),
                    registration: registrations.find(([service]) => service === 'ISessionRepositoryPicker')
                },
                {
                    implementations: [mobile ? mobileRepositoryPicker : defaultRepositoryPicker],
                    registration: [
                        'ISessionRepositoryPicker',
                        mobile ? 'MobileRepositoryPicker' : 'DefaultSessionRepositoryPicker'
                    ]
                }
            );
        });

        test(`${entry} registers the shared GitHub and comparison services required by its views`, () => {
            const dependencies = collectSourceDependencies(entry);
            const services = [
                'src/workbench/src/services/github/browser/githubService.ts',
                'src/workbench/src/contrib/sessions/browser/sessionComparisonService.ts'
            ];
            assert.deepStrictEqual(
                services.filter((file) => dependencies.has(file)),
                services
            );
        });

        test(`${entry} registers the Agents mode service required by its Sessions view`, () => {
            const module = 'src/workbench/src/services/agentsMode/browser/browserAgentsModeService.ts';
            const dependencies = collectSourceDependencies(entry);
            assert.deepStrictEqual(
                {
                    sessionsView: dependencies.has(
                        'src/workbench/src/contrib/sessions/browser/views/sessionsWindowScopeController.ts'
                    ),
                    registrations: dependencies.has(module) ? getSingletonRegistrations(module) : []
                },
                { sessionsView: true, registrations: [['IAgentsModeService', 'NullAgentsModeService']] }
            );
        });

        test(`${entry} registers the workspace-folder location service required by extension-host customers`, () => {
            const module = 'src/workbench/src/services/workspaces/common/workspaceFolderLocationService.ts';
            const dependencies = collectSourceDependencies(entry);
            const registrations = dependencies.has(module) ? getSingletonRegistrations(module) : [];
            assert.deepStrictEqual(
                registrations.filter(([id]) => id === 'IWorkspaceFolderLocationService'),
                [['IWorkspaceFolderLocationService', 'WorkspaceFolderLocationService']]
            );
        });

        test(`${entry} registers shared session and host services without relying on implementation side effects`, () => {
            const dependencies = collectSourceDependencies(entry);
            const registrations = dependencies.has(coreSessionsRegistrations)
                ? getSingletonRegistrations(coreSessionsRegistrations)
                : [];
            const required = [
                ['ISessionsProvidersService', 'SessionsProvidersService'],
                ['ISessionsService', 'SessionsService'],
                ['ISessionsManagementService', 'SessionsManagementService'],
                ['ISessionHostService', 'SessionHostService'],
                ['IFocusedSessionHostService', 'FocusedSessionHostService']
            ];
            assert.deepStrictEqual(
                required.map(([id]) => registrations.find(([service]) => service === id)),
                required
            );
        });

        test(`${entry} shares skills while selecting chat backgrounds only for the regular workbench`, () => {
            const mobile = entry.includes('.mobile.');
            const dependencies = collectSourceDependencies(entry);
            const registrations = [
                'src/sessions/src/contrib/chat/browser/chat.contribution.ts',
                'src/sessions/src/contrib/chat/browser/chat.desktop.contribution.ts',
                'src/sessions/src/contrib/chat/browser/chatBackground.contribution.ts',
                mobilePresentationRoot + 'mobile.contribution.ts'
            ]
                .filter((file) => dependencies.has(file))
                .flatMap(getSingletonRegistrations);
            assert.deepStrictEqual(
                {
                    backgroundModules: chatBackgroundPresentation.filter((file) => dependencies.has(file)),
                    factory: registrations.filter(([id]) => id === 'IChatViewFactory'),
                    backgroundService: registrations.filter(([id]) => id === 'ISessionsChatBackgroundService'),
                    agenticSkillsService: registrations.filter(([id]) => id === 'IAgenticSkillsService')
                },
                {
                    backgroundModules: mobile ? [] : chatBackgroundPresentation,
                    factory: [['IChatViewFactory', mobile ? 'MobileChatViewFactory' : 'DefaultChatViewFactory']],
                    backgroundService: mobile
                        ? []
                        : [['ISessionsChatBackgroundService', 'SessionsChatBackgroundService']],
                    agenticSkillsService: [['IAgenticSkillsService', 'AgenticSkillsService']]
                }
            );
        });

        test(`${entry} supplies required window services without loading desktop presentation on mobile`, () => {
            const mobile = entry.includes('.mobile.');
            const dependencies = collectSourceDependencies(entry);
            const modules = mobile
                ? [mobilePresentationRoot + 'mobile.contribution.ts']
                : [
                      'src/sessions/src/contrib/canvases/browser/windowCanvases.contribution.ts',
                      'src/sessions/src/contrib/canvases/browser/pinnedCanvases.contribution.ts',
                      'src/workbench/src/contrib/chatWindow/browser/chatWindow.contribution.ts'
                  ];
            const registrations = modules.filter((file) => dependencies.has(file)).flatMap(getSingletonRegistrations);
            const desktopPresentation = [
                'src/sessions/src/contrib/canvases/browser/windowCanvasEditor.ts',
                'src/sessions/src/contrib/canvases/browser/pinnedCanvasService.ts',
                'src/workbench/src/contrib/chatWindow/browser/chatWindowService.ts',
                'src/workbench/src/contrib/chatWindow/browser/media/chatWindow.css'
            ];
            assert.deepStrictEqual(
                {
                    canvas: registrations.find(([id]) => id === 'IWindowCanvasService'),
                    pinnedCanvas: registrations.find(([id]) => id === 'IPinnedCanvasService'),
                    chatWindow: registrations.find(([id]) => id === 'IChatWindowService'),
                    presentation: desktopPresentation.filter((file) => dependencies.has(file))
                },
                {
                    canvas: ['IWindowCanvasService', 'WindowCanvasService'],
                    pinnedCanvas: mobile ? undefined : ['IPinnedCanvasService', 'PinnedCanvasService'],
                    chatWindow: ['IChatWindowService', mobile ? 'NullChatWindowService' : 'ChatWindowService'],
                    presentation: mobile ? [] : desktopPresentation
                }
            );
        });

        test(`${entry} supplies layout and chat-input services without desktop features on mobile`, () => {
            const mobile = entry.includes('.mobile.');
            const dependencies = collectSourceDependencies(entry);
            const registrations = [
                'src/sessions/src/contrib/layout/browser/sessions.layout.contribution.ts',
                'src/sessions/src/contrib/layout/browser/sessions.mobile.layout.contribution.ts',
                'src/workbench/src/contrib/screenshotTool/browser/screenshotTool.contribution.ts',
                'src/sessions/src/contrib/worktreeSuggestion/browser/worktreeSuggestion.contribution.ts',
                mobilePresentationRoot + 'mobile.contribution.ts'
            ]
                .filter((file) => dependencies.has(file))
                .flatMap(getSingletonRegistrations);
            const worktreePresentation = [
                'worktreeSuggestionController.ts',
                'worktreeSuggestionInputPresentation.ts',
                'worktreeSuggestionIsolationPicker.ts',
                'worktreeSuggestionService.ts',
                'media/worktreeSuggestion.css'
            ].map((file) => 'src/workbench/src/contrib/sessions/browser/worktreeSuggestion/' + file);
            assert.deepStrictEqual(
                {
                    workingSet: registrations.filter(([id]) => id === 'ISessionEditorWorkingSetService'),
                    screenshot: registrations.filter(([id]) => id === 'IScreenshotToolService'),
                    worktreeSuggestion: registrations.filter(([id]) => id === 'IWorktreeSuggestionService'),
                    desktopLayout: dependencies.has(
                        'src/sessions/src/contrib/layout/browser/desktopLayoutController.ts'
                    ),
                    desktopScreenshot: dependencies.has(
                        'src/workbench/src/contrib/screenshotTool/browser/screenshotToolService.ts'
                    ),
                    worktreeContribution: dependencies.has(
                        'src/sessions/src/contrib/worktreeSuggestion/browser/worktreeSuggestion.contribution.ts'
                    ),
                    worktreePresentation: worktreePresentation.filter((file) => dependencies.has(file))
                },
                {
                    workingSet: [['ISessionEditorWorkingSetService', 'SessionEditorWorkingSetService']],
                    screenshot: mobile ? [] : [['IScreenshotToolService', 'ScreenshotToolService']],
                    worktreeSuggestion: mobile ? [] : [['IWorktreeSuggestionService', 'WorktreeSuggestionService']],
                    desktopLayout: !mobile,
                    desktopScreenshot: !mobile,
                    worktreeContribution: !mobile,
                    worktreePresentation: mobile ? [] : worktreePresentation
                }
            );
        });

        test(`${entry} selects edit, list, attachment and chat-view presentation without importing the other entry`, () => {
            const mobile = entry.includes('.mobile.');
            const dependencies = collectSourceDependencies(entry);
            const normal = [
                defaultChatPresentation,
                defaultEditPresentation,
                defaultListPresentation,
                'src/workbench/src/contrib/chat/browser/attachments/defaultChatAttachmentWidgetRegistry.ts',
                'src/workbench/src/contrib/chat/browser/actions/chatScreenshotContextPicker.ts'
            ];
            const experimental = [
                'mobileChatEditPresenter.ts',
                'mobileSessionsListPresentation.ts',
                'mobileAttachmentContext.ts',
                'mobileChatViewFactory.ts'
            ].map((file) => mobilePresentationRoot + file);
            const registrations = [
                defaultChatPresentation,
                defaultSessionsRegistrations,
                mobilePresentationRoot + 'mobile.contribution.ts',
                'src/workbench/src/contrib/chat/browser/chat.shared.contribution.ts'
            ]
                .filter((file) => dependencies.has(file))
                .flatMap(getSingletonRegistrations);
            assert.deepStrictEqual(
                {
                    files: [...normal, ...experimental].filter((file) => dependencies.has(file)),
                    edit: registrations.filter(([id]) => id === 'IChatEditPresentationService'),
                    list: registrations.filter(([id]) => id === 'ISessionsListPresentation'),
                    attachments: registrations.filter(([id]) => id === 'IChatAttachmentWidgetRegistry')
                },
                {
                    files: mobile ? experimental : normal,
                    edit: [
                        [
                            'IChatEditPresentationService',
                            mobile ? 'MobileChatEditPresenter' : 'DefaultChatEditPresentationService'
                        ]
                    ],
                    list: [
                        [
                            'ISessionsListPresentation',
                            mobile ? 'MobileSessionsListPresentation' : 'DefaultSessionsListPresentation'
                        ]
                    ],
                    attachments: [
                        [
                            'IChatAttachmentWidgetRegistry',
                            mobile ? 'ChatAttachmentWidgetRegistry' : 'DefaultChatAttachmentWidgetRegistry'
                        ]
                    ]
                }
            );
        });

        test(`${entry} selects only its own Automations view, dialog and accessible view`, () => {
            const mobile = entry.includes('.mobile.');
            const dependencies = collectSourceDependencies(entry);
            const automationsRoot = 'src/sessions/src/contrib/automations/browser/';
            const normal = [
                automationsRoot + 'automations.desktop.contribution.ts',
                automationsRoot + 'defaultAutomationDialogService.ts',
                automationsRoot + 'automationsEditor.ts',
                automationsRoot + 'automationsModalWidget.ts',
                'src/sessions/src/contrib/sessions/browser/views/automationsView.ts',
                'src/sessions/src/contrib/sessions/browser/views/automationsAccessibility.ts'
            ];
            const experimental = [
                'mobileAutomationsView.ts',
                'mobileAutomationDialogService.ts',
                'mobileAutomationsAccessibility.ts'
            ].map((file) => mobilePresentationRoot + file);
            const registrations = [
                automationsRoot + 'automations.contribution.ts',
                automationsRoot + 'automations.desktop.contribution.ts',
                mobilePresentationRoot + 'mobile.contribution.ts'
            ]
                .filter((file) => dependencies.has(file))
                .flatMap(getSingletonRegistrations);
            assert.deepStrictEqual(
                {
                    files: [...normal, ...experimental].filter((file) => dependencies.has(file)),
                    dialog: registrations.filter(([id]) => id === 'IAutomationDialogService')
                },
                {
                    files: mobile ? experimental : normal,
                    dialog: [
                        [
                            'IAutomationDialogService',
                            mobile ? 'MobileAutomationDialogService' : 'DefaultAutomationDialogService'
                        ]
                    ]
                }
            );
        });

        test(`${entry} loads shared composer contributions`, () => {
            const dependencies = collectSourceDependencies(entry);
            const contributions = [
                'src/sessions/src/contrib/chat/browser/sharedChatInputComposer.contribution.ts',
                'src/sessions/src/browser/parts/sessionsPartContent.registration.ts'
            ];
            assert.deepStrictEqual(
                contributions.filter((file) => dependencies.has(file)),
                contributions
            );
        });

        test(`${entry} keeps attachment context registration outside the restore-blocking phase`, () => {
            const file = entry.includes('.mobile.')
                ? mobilePresentationRoot + 'mobileAttachmentContext.ts'
                : defaultChatPresentation;
            assert.match(
                fs.readFileSync(path.join(repositoryRoot, file), 'utf8'),
                /registerWorkbenchContribution2\(\s*['"]chat\.(?:mobileAttachmentContext|attachmentContext)['"],\s*\w+,\s*WorkbenchPhase\.AfterRestored,?\s*\);/
            );
        });

        test(`${entry} includes redesigned input and edit rendering only for the mobile entry`, () => {
            const dependencies = collectSourceDependencies(entry);
            const mobile = entry.includes('.mobile.');
            const implementations = [
                'src/sessions/src/contrib/mobile/browser/mobileChatEditRow.ts',
                'src/sessions/src/contrib/mobile/browser/mobileSessionsListPresentation.ts'
            ];
            assert.deepStrictEqual(
                implementations.map((file) => dependencies.has(file)),
                implementations.map(() => mobile)
            );
        });
    }

    test('mobile embedder and mock bootstrap share the Agents mobile entry', () => {
        const entries = [
            'src/sessions/src/agents.web.mobile.main.internal.ts',
            'src/sessions/tests/agents.web.mobile.test.internal.ts'
        ];
        assert.deepStrictEqual(
            entries.filter((entry) =>
                collectSourceDependencies(entry).has('src/sessions/src/agents.web.mobile.main.ts')
            ),
            entries
        );
    });

    test('mobile core registers the artifact and MCP OAuth services required by shared customers', () => {
        const registrations = getSingletonRegistrations('src/sessions/src/sessions.core.main.ts');
        const required = [
            ['IArtifactIntegrationRegistry', 'ArtifactIntegrationRegistry'],
            ['IAgentHostMcpOAuthMetadataService', 'AgentHostMcpOAuthMetadataService']
        ];
        assert.deepStrictEqual(
            required.map(([id]) => registrations.find(([service]) => service === id)),
            required
        );
    });

    test('mobile registers every service its code injects that the web Agents window registers', () => {
        const mobile = collectServiceUsage(
            collectSourceDependencies('src/sessions/src/agents.web.mobile.main.internal.ts')
        );
        const web = collectServiceUsage(collectSourceDependencies('src/sessions/src/sessions.web.main.ts'));
        const missing = [...mobile.injected]
            .filter(([service]) => !mobile.isRegistered(service) && web.isRegistered(service))
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        const unexpected = missing
            .filter(([service]) => !Object.hasOwn(servicesMobileNeverCreates, service))
            .map(([service, users]) => `${service} <- ${[...users].sort().join(', ')}`);
        // A constructor that injects a missing service throws `UNKNOWN service` the first time it runs on a phone.
        // Register a phone implementation of a narrow service the shared code needs, rather than a null of a
        // desktop service. List a service below only when its users are never created on a phone.
        assert.deepStrictEqual(
            missing.map(([service]) => service),
            Object.keys(servicesMobileNeverCreates).sort(),
            `Mobile does not register:\n${unexpected.join('\n')}`
        );
    });

    for (const entry of [
        'src/workbench/src/workbench.web.main.internal.ts',
        'src/workbench/src/workbench.desktop.main.ts'
    ]) {
        test(`${entry} excludes the Agents window and editor session UI`, () => {
            const dependencies = collectSourceDependencies(entry);
            const unexpected = [...dependencies].filter(
                (file) =>
                    file.startsWith('src/sessions/src/') ||
                    file.includes('/contrib/sessions/browser/agentsView/') ||
                    file.endsWith('/chat.shared.contribution.ts')
            );
            assert.deepStrictEqual(unexpected, []);
        });
    }

    for (const target of ['web', 'desktop', 'server-web'] as const) {
        test(`${target} production resource copying excludes dedicated mobile assets`, () => {
            const resources = getResourcePaths(path.join(repositoryRoot, 'src'), target);
            assert.deepStrictEqual(resources.map((file) => `src/${file}`).filter(isMobileEntryFile), []);
        });
    }

    test('entries that load the Settings editor also register the Agents mode service it injects', () => {
        const settingsEditor = 'src/workbench/src/contrib/preferences/browser/settingsEditor2.ts';
        const agentsModeRegistration = 'src/workbench/src/services/agentsMode/browser/browserAgentsModeService.ts';
        const entries = [
            'src/sessions/src/sessions.web.main.ts',
            'src/sessions/src/agents.web.mobile.main.ts',
            'src/workbench/src/workbench.desktop.main.ts',
            'src/workbench/src/workbench.web.main.ts'
        ];
        const missing = entries.filter((entry) => {
            const dependencies = collectSourceDependencies(entry);
            return dependencies.has(settingsEditor) && !dependencies.has(agentsModeRegistration);
        });
        assert.deepStrictEqual(missing, []);
        assert.ok(collectSourceDependencies('src/workbench/src/workbench.desktop.main.ts').has(settingsEditor));
    });

    test('the desktop editor only loads the inactive Agents mode service', () => {
        const dependencies = collectSourceDependencies('src/workbench/src/workbench.desktop.main.ts');
        const registrations = [...dependencies]
            .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts'))
            .flatMap((file) => getSingletonRegistrations(file).filter(([id]) => id === 'IAgentsModeService'));
        assert.deepStrictEqual(registrations, [['IAgentsModeService', 'NullAgentsModeService']]);
        assert.ok(!dependencies.has('src/workbench/src/services/agentsMode/browser/agentsModeService.ts'));
    });

    test('full chat imports retain the original script-widget CSS precedence', () => {
        const imports = readImports('src/sessions/src/sessions.common.main.ts');
        const desktop = imports.indexOf('./contrib/chat/browser/chat.desktop.contribution.js');
        const shared = imports.indexOf('./contrib/chat/browser/chat.contribution.js');
        assert.ok(desktop >= 0 && shared > desktop);
    });
});

function getSingletonRegistrations(file: string): string[][] {
    const source = ts.createSourceFile(
        file,
        fs.readFileSync(path.join(repositoryRoot, file), 'utf8'),
        ts.ScriptTarget.Latest,
        true
    );
    return source.statements.flatMap((statement) => {
        if (
            !ts.isExpressionStatement(statement) ||
            !ts.isCallExpression(statement.expression) ||
            !ts.isIdentifier(statement.expression.expression) ||
            statement.expression.expression.text !== 'registerSingleton'
        ) {
            return [];
        }
        return [statement.expression.arguments.slice(0, 2).map((argument) => argument.getText(source))];
    });
}

/**
 * Finds the services, by decorator name, that constructors and `accessor.get` calls in the given files ask for,
 * and whether the files register them. Registrations match by decorator id, so a refined decorator matches its base.
 */
function collectServiceUsage(files: Iterable<string>): {
    injected: Map<string, Set<string>>;
    isRegistered(service: string): boolean;
} {
    const sources = [...files]
        .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts'))
        .map((file) => {
            let source = sourceFilesByFile.get(file);
            if (!source) {
                source = ts.createSourceFile(
                    file,
                    fs.readFileSync(path.join(repositoryRoot, file), 'utf8'),
                    ts.ScriptTarget.Latest,
                    true
                );
                sourceFilesByFile.set(file, source);
            }
            return source;
        });
    const decoratorIds = new Map<string, string>();
    const refinements = new Map<string, string>();
    for (const source of sources) {
        for (const match of source.text.matchAll(
            /const (?<name>I\w+)\s*=\s*createDecorator\b[^(]*\(\s*['"](?<id>[^'"]+)['"]/g
        )) {
            decoratorIds.set(match.groups!.name, match.groups!.id);
        }
        for (const match of source.text.matchAll(
            /const (?<name>I\w+)\s*=\s*refineServiceDecorator\b[^(]*\(\s*(?<base>I\w+),?\s*\)/g
        )) {
            refinements.set(match.groups!.name, match.groups!.base);
        }
    }
    for (let changed = true; changed;) {
        changed = false;
        for (const [name, base] of refinements) {
            const id = decoratorIds.get(base);
            if (id && !decoratorIds.has(name)) {
                decoratorIds.set(name, id);
                changed = true;
            }
        }
    }
    const serviceOf = (node: ts.Node | undefined) =>
        node && ts.isIdentifier(node) && decoratorIds.has(node.text) ? node.text : undefined;
    const injected = new Map<string, Set<string>>();
    const registered = new Set<string>();
    const addUser = (service: string, user: string) => {
        let users = injected.get(service);
        if (!users) {
            users = new Set();
            injected.set(service, users);
        }
        users.add(user);
    };
    for (const source of sources) {
        const visit = (node: ts.Node): void => {
            if (ts.isClassLike(node)) {
                for (const parameter of node.members.find(ts.isConstructorDeclaration)?.parameters ?? []) {
                    for (const decorator of ts.getDecorators(parameter) ?? []) {
                        const service = serviceOf(decorator.expression);
                        if (service) {
                            addUser(service, `${source.fileName}#${node.name?.text ?? '<anonymous>'}`);
                        }
                    }
                }
            }
            if (ts.isCallExpression(node)) {
                const callee = node.expression;
                const calleeName = ts.isIdentifier(callee)
                    ? callee.text
                    : ts.isPropertyAccessExpression(callee)
                      ? callee.name.text
                      : undefined;
                const service = serviceOf(node.arguments[0]);
                if (
                    service &&
                    calleeName === 'get' &&
                    ts.isPropertyAccessExpression(callee) &&
                    ts.isIdentifier(callee.expression) &&
                    /accessor$/i.test(callee.expression.text)
                ) {
                    addUser(service, source.fileName);
                }
                if (
                    service &&
                    (calleeName === 'registerSingleton' || calleeName === 'set' || calleeName === 'defineInstance')
                ) {
                    registered.add(decoratorIds.get(service)!);
                }
            }
            // `new ServiceCollection([IFoo, instance], ...)`
            if (ts.isArrayLiteralExpression(node) && node.elements.length === 2) {
                const service = serviceOf(node.elements[0]);
                if (service) {
                    registered.add(decoratorIds.get(service)!);
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
    return { injected, isRegistered: (service) => registered.has(decoratorIds.get(service)!) };
}

function isMobileEntryFile(file: string): boolean {
    return (
        file.startsWith('src/sessions/src/contrib/mobile/') ||
        file.startsWith('src/sessions/src/browser/mobile/') ||
        /^src\/sessions\/src\/sessions\.core(?:\.web)?\.main\.ts$/.test(file)
    );
}

function readImports(file: string): string[] {
    return scanDependencies(file, fs.readFileSync(path.join(repositoryRoot, file), 'utf8')).imports;
}

/** Includes type imports conservatively: neither source graph may depend on the other presentation. */
function collectSourceDependencies(entry: string): Set<string> {
    const visited = new Set<string>();
    const pending = [entry];
    while (pending.length > 0) {
        const file = pending.pop()!;
        if (visited.has(file)) {
            continue;
        }
        visited.add(file);
        if (!file.endsWith('.ts') && !file.endsWith('.js')) {
            continue;
        }
        let dependencies = dependenciesByFile.get(file);
        if (!dependencies) {
            dependencies = readImports(file)
                .filter((specifier) => specifier.startsWith('.') || specifier.startsWith('@vswork/'))
                .map((specifier) => {
                    const resolved = specifier.startsWith('@vswork/')
                        ? path.resolve(repositoryRoot, specifier.replace(/^@vswork\/([^/]+)\//, 'src/$1/src/'))
                        : path.resolve(repositoryRoot, path.dirname(file), specifier);
                    const candidates = [
                        resolved.replace(/\.js$/, '.ts'),
                        resolved.replace(/\.js$/, '.tsx'),
                        resolved.replace(/\.js$/, '.d.ts'),
                        resolved
                    ];
                    const dependency = candidates.find(
                        (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()
                    );
                    assert.ok(dependency, `Cannot resolve ${specifier} from ${file}`);
                    return path.relative(repositoryRoot, dependency).replaceAll('\\', '/');
                });
            dependenciesByFile.set(file, dependencies);
        }
        pending.push(...dependencies);
    }
    return visited;
}
