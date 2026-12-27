/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { getWindowId } from '../../../base/browser/dom.js';
import { mainWindow } from '../../../base/browser/window.js';
import { mock, upcastPartial } from '../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../base/test/common/utils.js';
import { INativeHostService } from '../../../platform/native/common/native.js';
import {
	IOpenedMainWindow,
	IOpenEmptyWindowOptions,
	IOpenWindowOptions,
	IWindowOpenable,
	isFolderToOpen,
	isWorkspaceToOpen
} from '../../../platform/window/common/window.js';
import { constObservable } from '../../../base/common/observable.js';
import { isEqual } from '../../../base/common/resources.js';
import { URI } from '../../../base/common/uri.js';
import {
	getChatSessionToOpenInEditor,
	openSessionInVSCode,
	returnToVSCodeEditor,
	shouldShowReturnToVSCodeEditor
} from '../../electron-browser/actions/vscodeActions.js';
import { IChat, ISession, ISessionFolder, SessionStatus } from '../../../workbench/services/sessions/common/session.js';
import { IRecentSessionWorkspace, ISessionWorkspacesService } from '../../../workbench/services/sessions/common/sessionWorkspaces.js';
import { TestSessionWorkspacesService } from '../../../workbench/contrib/sessions/test/browser/testSessionWorkspacesService.js';
import { ISessionsProvidersService } from '../../../workbench/contrib/sessions/browser/sessionsProvidersService.js';
import { Codicon } from '../../../base/common/codicons.js';
import { agentHostAuthority, toAgentHostUri } from '../../../platform/agentHost/common/agentHostUri.js';
import { IAgentHostSessionsProvider } from '../../../workbench/contrib/sessions/common/agentHostSessionsProvider.js';
import { ISessionsProvider } from '../../../workbench/contrib/sessions/common/sessionsProvider.js';
import { LabelService } from '../../../workbench/services/label/common/labelService.js';
import { workbenchInstantiationService } from '../../../workbench/test/browser/workbenchTestServices.js';
import { ILabelService } from '../../../platform/label/common/label.js';
import { TestInstantiationService } from '../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { INotificationService } from '../../../platform/notification/common/notification.js';
import { IGitHubEnvironmentDevTunnelService } from '../../../platform/agentHost/common/missionControlEnvironment.js';
import { NullGitHubEnvironmentDevTunnelService } from '../../../platform/agentHost/test/common/testGitHubEnvironmentDevTunnelService.js';

suite('VS Code Actions', () => {
	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	let instantiationService: TestInstantiationService;
	let labelService: LabelService;
	let notifications: string[];

	setup(() => {
		instantiationService = workbenchInstantiationService(undefined, disposables);
		labelService = disposables.add(instantiationService.createInstance(LabelService));
		instantiationService.stub(ILabelService, labelService);
		instantiationService.stub(ISessionsProvidersService, upcastPartial<ISessionsProvidersService>({ getProvider: () => undefined }));
		instantiationService.stub(ISessionWorkspacesService, new TestSessionWorkspacesService());
		instantiationService.stub(IGitHubEnvironmentDevTunnelService, new NullGitHubEnvironmentDevTunnelService());
		notifications = [];
		instantiationService.stub(
			INotificationService,
			upcastPartial<INotificationService>({
				info: message => {
					notifications.push(String(message));
				}
			})
		);
	});

	test('shows return action only when there is no other main window', () => {
		const currentWindow = createWindow(1);
		const otherWindow = createWindow(2);

		assert.deepStrictEqual(
			{
				onlyAgentsWindow: shouldShowReturnToVSCodeEditor([currentWindow], currentWindow.id),
				agentsWindowNotListed: shouldShowReturnToVSCodeEditor([], currentWindow.id),
				otherWindowOpen: shouldShowReturnToVSCodeEditor([currentWindow, otherWindow], currentWindow.id),
				onlyOtherWindowListed: shouldShowReturnToVSCodeEditor([otherWindow], currentWindow.id)
			},
			{
				onlyAgentsWindow: true,
				agentsWindowNotListed: true,
				otherWindowOpen: false,
				onlyOtherWindowListed: false
			}
		);
	});

	test('opens an editor window before closing the Agents window', async () => {
		const calls: string[] = [];
		const nativeHostService = new (class extends mock<INativeHostService>() {
			override async openWindow(): Promise<void> {
				calls.push('open');
			}
			override async closeWindow(options?: { targetWindowId?: number }): Promise<void> {
				calls.push(`close:${options?.targetWindowId}`);
			}
		})();

		await returnToVSCodeEditor(nativeHostService, 7);

		assert.deepStrictEqual(calls, ['open', 'close:7']);
	});

	test('only transfers materialized sessions to the editor window', () => {
		const provisional = createSession('provisional', false);
		const materialized = createSession('materialized', true);

		// Created per the provider's status: a draft carries no flag that says it is one.
		assert.deepStrictEqual(
			{
				provisional: getChatSessionToOpenInEditor(provisional)?.toString(),
				provisionalChat: getChatSessionToOpenInEditor(provisional, provisional.mainChat.get())?.toString(),
				materialized: getChatSessionToOpenInEditor(materialized)?.toString(),
				materializedChat: getChatSessionToOpenInEditor(materialized, materialized.mainChat.get())?.toString(),
				missing: getChatSessionToOpenInEditor(undefined)
			},
			{
				provisional: undefined,
				provisionalChat: undefined,
				materialized: 'test:/materialized',
				materializedChat: 'test:/materialized/chat',
				missing: undefined
			}
		);
	});

	test('opens every active chat workspace folder in one editor window', async () => {
		const calls: { folders?: { uri: string; label: string | undefined }[]; forceNewWindow?: boolean; chatSessionToOpen?: string }[] = [];
		const nativeHostService = new (class extends mock<INativeHostService>() {
			override async getWindows(): Promise<IOpenedMainWindow[]> {
				return [];
			}
			override async openWindow(toOpen?: IOpenEmptyWindowOptions | IWindowOpenable[], options?: IOpenWindowOptions): Promise<void> {
				calls.push({
					folders: Array.isArray(toOpen)
						? toOpen.filter(isFolderToOpen).map(openable => ({ uri: openable.folderUri.toString(), label: openable.label }))
						: undefined,
					forceNewWindow: options?.forceNewWindow,
					chatSessionToOpen: options?.chatSessionToOpen?.toString()
				});
			}
		})();
		const session = createSession('multi-folder', true, [URI.file('/repo-b'), URI.file('/repo-c')]);

		instantiationService.stub(INativeHostService, nativeHostService);
		await instantiationService.invokeFunction(openSessionInVSCode, session);

		assert.deepStrictEqual(calls, [
			{
				folders: [
					{ uri: 'file:///repo-b', label: undefined },
					{ uri: 'file:///repo-c', label: undefined }
				],
				forceNewWindow: true,
				chatSessionToOpen: 'test:/multi-folder'
			}
		]);
	});

	test(`opens the workspace file a session was created in while it has the session's folders`, async () => {
		const alpha = URI.file('/work/alpha');
		const beta = URI.file('/work/beta');
		const gamma = URI.file('/work/gamma');
		const workspaceFile = (name: string) => URI.file(`/work/${name}.code-workspace`);
		// The catalogue as the Agents window last read it, which can be behind the files
		const workspaces: IRecentSessionWorkspace[] = ['ab', 'renamed', 'edited', 'deleted', 'partial'].map(name => ({
			uri: workspaceFile(name),
			name,
			folders: [alpha, beta],
			owned: true,
			...(name === 'renamed' ? { previousUris: [workspaceFile('old')] } : {})
		}));
		workspaces.push({ uri: workspaceFile('a'), name: 'a', folders: [alpha], owned: true });
		// The folders read from each file, and whether folder entries in it, such as paths on a remote, were not read
		const files: [URI, URI[], boolean?][] = [
			[workspaceFile('ab'), [alpha, beta]],
			[workspaceFile('a'), [alpha]],
			[workspaceFile('renamed'), [alpha, beta]],
			[workspaceFile('edited'), [alpha, beta, gamma]],
			[workspaceFile('removed'), [alpha, beta]],
			[workspaceFile('partial'), [alpha, beta], true]
		];
		instantiationService.stub(
			ISessionWorkspacesService,
			new TestSessionWorkspacesService(workspaces, true, {
				resolveWorkspaceFile: async uri => {
					const [, folders, skippedFolders] = files.find(([file]) => isEqual(file, uri)) ?? [];
					if (!folders) {
						throw new Error('File not found');
					}
					return { uri, name: uri.path, folders, owned: true, skippedFolders: !!skippedFolders };
				}
			})
		);
		const calls: { open: string[]; forceNewWindow?: boolean; chat?: string }[] = [];
		instantiationService.stub(
			INativeHostService,
			new (class extends mock<INativeHostService>() {
				override async getWindows(): Promise<IOpenedMainWindow[]> {
					return [];
				}
				override async openWindow(toOpen?: IOpenEmptyWindowOptions | IWindowOpenable[], options?: IOpenWindowOptions): Promise<void> {
					calls.push({
						open: Array.isArray(toOpen)
							? toOpen.map(openable =>
									isWorkspaceToOpen(openable)
										? `workspace ${openable.workspaceUri.path}`
										: isFolderToOpen(openable)
											? `folder ${openable.folderUri.path}`
											: 'other'
								)
							: [],
						forceNewWindow: options?.forceNewWindow,
						chat: options?.chatSessionToOpen?.toString()
					});
				}
			})()
		);
		const folder = (root: URI, workingDirectory = root): ISessionFolder => ({ root, workingDirectory, name: root.path, description: undefined });
		const session = createSession('session', true, [alpha]);

		const results: Record<string, { open: string[]; forceNewWindow?: boolean; chat?: string }> = {};
		for (const [name, file, folders] of [
			['same folders', 'ab', [folder(alpha), folder(beta)]],
			['same folders in another order', 'ab', [folder(beta), folder(alpha)]],
			['one folder', 'a', [folder(alpha)]],
			['renamed workspace', 'old', [folder(alpha), folder(beta)]],
			['chat added a folder', 'ab', [folder(alpha), folder(beta), folder(gamma)]],
			['workspace file has another folder now', 'edited', [folder(alpha), folder(beta)]],
			['workspace file deleted', 'deleted', [folder(alpha), folder(beta)]],
			['workspace file has a folder that was not read', 'partial', [folder(alpha), folder(beta)]],
			['workspace no longer known', 'removed', [folder(alpha), folder(beta)]],
			['worktree', 'ab', [folder(alpha, URI.file('/work/alpha.worktrees/session')), folder(beta)]]
		] satisfies [string, string, ISessionFolder[]][]) {
			const chat = upcastPartial<IChat>({
				resource: URI.parse('test:/chat'),
				workspace: constObservable({
					...session.mainChat.get().workspace.get()!,
					folders,
					workspaceConfig: { uri: workspaceFile(file), name: file, folders: [alpha, beta] }
				})
			});
			await instantiationService.invokeFunction(openSessionInVSCode, session, chat);
			results[name] = calls.pop()!;
		}

		const workspace = (name: string) => ({ open: [`workspace /work/${name}.code-workspace`], forceNewWindow: true, chat: 'test:/chat' });
		const folders = (...paths: string[]) => ({ open: paths.map(path => `folder ${path}`), forceNewWindow: true, chat: 'test:/chat' });
		assert.deepStrictEqual(results, {
			'same folders': workspace('ab'),
			'same folders in another order': workspace('ab'),
			'one folder': workspace('a'),
			'renamed workspace': workspace('renamed'),
			'chat added a folder': folders('/work/alpha', '/work/beta', '/work/gamma'),
			'workspace file has another folder now': folders('/work/alpha', '/work/beta'),
			'workspace file deleted': folders('/work/alpha', '/work/beta'),
			'workspace file has a folder that was not read': folders('/work/alpha', '/work/beta'),
			'workspace no longer known': folders('/work/alpha', '/work/beta'),
			'worktree': folders('/work/alpha.worktrees/session', '/work/beta')
		});
	});

	test(`focuses an editor window whose workspace has exactly the session's folders`, async () => {
		const alpha = URI.file('/work/alpha');
		const beta = URI.file('/work/beta');
		const gamma = URI.file('/work/gamma');
		const untitled = (id: string) => URI.file(`/user-data/Workspaces/${id}/workspace.json`);
		const saved = URI.file('/work/ab.code-workspace');
		const files: [URI, URI[], boolean?][] = [
			[untitled('ab'), [alpha, beta]],
			[untitled('abg'), [alpha, beta, gamma]],
			[untitled('ag'), [alpha, gamma]],
			[untitled('bg-and-remote'), [beta, gamma], true],
			[saved, [alpha, beta]]
		];
		const workspaceWindow = (id: number, workspace: string): IOpenedMainWindow => ({
			...createWindow(id),
			workspace: { id: workspace, configPath: untitled(workspace) }
		});
		const windows: IOpenedMainWindow[] = [
			workspaceWindow(getWindowId(mainWindow), 'ag'),
			workspaceWindow(2, 'abg'),
			workspaceWindow(3, 'unreadable'),
			workspaceWindow(4, 'ab'),
			workspaceWindow(6, 'bg-and-remote'),
			{ ...createWindow(5), workspace: { id: 'alpha', uri: alpha } }
		];
		instantiationService.stub(
			ISessionWorkspacesService,
			new TestSessionWorkspacesService([{ uri: saved, name: 'ab', folders: [alpha, beta], owned: true }], true, {
				resolveWorkspaceFile: async uri => {
					const [, folders, skippedFolders] = files.find(([file]) => isEqual(file, uri)) ?? [];
					if (!folders) {
						throw new Error('File not found');
					}
					return { uri, name: uri.path, folders, owned: true, skippedFolders: !!skippedFolders };
				}
			})
		);
		const calls: { open: string[]; forceNewWindow?: boolean; chat?: string }[] = [];
		instantiationService.stub(
			INativeHostService,
			new (class extends mock<INativeHostService>() {
				override async getWindows(): Promise<IOpenedMainWindow[]> {
					return windows;
				}
				override async openWindow(toOpen?: IOpenEmptyWindowOptions | IWindowOpenable[], options?: IOpenWindowOptions): Promise<void> {
					calls.push({
						open: Array.isArray(toOpen)
							? toOpen.map(openable =>
									isWorkspaceToOpen(openable)
										? `workspace ${openable.workspaceUri.path}`
										: isFolderToOpen(openable)
											? `folder ${openable.folderUri.path}`
											: 'other'
								)
							: [],
						forceNewWindow: options?.forceNewWindow,
						chat: options?.chatSessionToOpen?.toString()
					});
				}
			})()
		);
		const session = createSession('session', true, [alpha]);

		const results: Record<string, { open: string[]; forceNewWindow?: boolean; chat?: string }> = {};
		for (const [name, folders, workspaceFile] of [
			['same folders in another order', [beta, alpha], undefined],
			['three folders', [alpha, beta, gamma], undefined],
			['only the Agents window has the folders', [alpha, gamma], undefined],
			['a window has the folders and one that was not read', [beta, gamma], undefined],
			['one folder', [alpha], undefined],
			['workspace file the session was created in', [alpha, beta], saved]
		] satisfies [string, URI[], URI | undefined][]) {
			const chat = upcastPartial<IChat>({
				resource: URI.parse('test:/chat'),
				workspace: constObservable({
					...session.mainChat.get().workspace.get()!,
					folders: folders.map(folder => ({ root: folder, workingDirectory: folder, name: folder.path, description: undefined })),
					workspaceConfig: workspaceFile && { uri: workspaceFile, name: 'ab', folders: [alpha, beta] }
				})
			});
			await instantiationService.invokeFunction(openSessionInVSCode, session, chat);
			results[name] = calls.pop()!;
		}

		const open = (...open: string[]) => ({ open, forceNewWindow: true, chat: 'test:/chat' });
		assert.deepStrictEqual(results, {
			'same folders in another order': open('workspace /user-data/Workspaces/ab/workspace.json'),
			'three folders': open('workspace /user-data/Workspaces/abg/workspace.json'),
			'only the Agents window has the folders': open('folder /work/alpha', 'folder /work/gamma'),
			'a window has the folders and one that was not read': open('folder /work/beta', 'folder /work/gamma'),
			'one folder': open('folder /work/alpha'),
			'workspace file the session was created in': open('workspace /work/ab.code-workspace')
		});
	});

	test('opens an empty local editor window without a remote session workspace', async () => {
		const calls: (IOpenEmptyWindowOptions | IWindowOpenable[] | undefined)[] = [];
		const nativeHostService = new (class extends mock<INativeHostService>() {
			override async openWindow(toOpen?: IOpenEmptyWindowOptions | IWindowOpenable[]): Promise<void> {
				calls.push(toOpen);
			}
		})();

		instantiationService.stub(INativeHostService, nativeHostService);
		await instantiationService.invokeFunction(openSessionInVSCode, undefined);
		await instantiationService.invokeFunction(openSessionInVSCode, createSession('no-workspace', true));
		await instantiationService.invokeFunction(openSessionInVSCode, createSession('empty-workspace', true, []));

		assert.deepStrictEqual(calls, [undefined, undefined, undefined]);
	});

	test('opens the clicked nested chat and its workspace instead of the active chat', async () => {
		const calls: { folders: string[]; chat: string | undefined }[] = [];
		const session = createSession('parent', true, [URI.file('/active')]);
		const folder = URI.file('/nested');
		const chat = upcastPartial<IChat>({
			resource: URI.parse('test:/nested-chat'),
			workspace: constObservable({
				...session.mainChat.get().workspace.get()!,
				folders: [{ root: folder, workingDirectory: folder, name: 'nested', description: undefined }]
			})
		});
		instantiationService.stub(
			INativeHostService,
			new (class extends mock<INativeHostService>() {
				override async openWindow(toOpen?: IOpenEmptyWindowOptions | IWindowOpenable[], options?: IOpenWindowOptions): Promise<void> {
					calls.push({
						folders: Array.isArray(toOpen) ? toOpen.filter(isFolderToOpen).map(folder => folder.folderUri.toString()) : [],
						chat: options?.chatSessionToOpen?.toString()
					});
				}
			})()
		);

		await instantiationService.invokeFunction(openSessionInVSCode, session, chat);

		assert.deepStrictEqual(calls, [{ folders: ['file:///nested'], chat: 'test:/nested-chat' }]);
	});

	for (const folders of [
		[toAgentHostUri(URI.file('C:\\Users\\test\\project'), agentHostAuthority('cloudsandbox:environment'))],
		[URI.file('/local/project'), toAgentHostUri(URI.file('/remote/project'), agentHostAuthority('ws:host'))]
	]) {
		test(`opens only an empty new Editor for unsupported remote folders (${folders.length} folders)`, async () => {
			const calls: { toOpen?: IOpenEmptyWindowOptions | IWindowOpenable[]; options?: IOpenWindowOptions }[] = [];
			const session = createSession('unsupported', true, folders);
			const provider: ISessionsProvider = upcastPartial<IAgentHostSessionsProvider>({ id: 'agenthost-test', remoteAddress: 'cloudsandbox:environment' });
			instantiationService.stub(
				INativeHostService,
				new (class extends mock<INativeHostService>() {
					override async openWindow(toOpen?: IOpenEmptyWindowOptions | IWindowOpenable[], options?: IOpenWindowOptions): Promise<void> {
						calls.push({ toOpen, options });
					}
				})()
			);
			instantiationService.stub(ISessionsProvidersService, { getProvider: <T extends ISessionsProvider>() => provider as T });
			await instantiationService.invokeFunction(openSessionInVSCode, session);
			assert.deepStrictEqual(
				{
					calls,
					session: session.resource.toString(),
					folders: session.mainChat
						.get()
						.workspace.get()
						?.folders.map(folder => folder.workingDirectory.toString())
				},
				{
					calls: [{ toOpen: { remoteAuthority: null }, options: undefined }],
					session: 'test:/unsupported',
					folders: folders.map(folder => folder.toString())
				}
			);
		});
	}

	test('propagates a failure to open the fallback Editor window', async () => {
		const error = new Error('Editor window could not be opened');
		instantiationService.stub(
			INativeHostService,
			new (class extends mock<INativeHostService>() {
				override async openWindow(): Promise<void> {
					throw error;
				}
			})()
		);
		instantiationService.stub(ISessionsProvidersService, { getProvider: () => undefined });
		await assert.rejects(
			instantiationService.invokeFunction(
				openSessionInVSCode,
				createSession('unsupported', true, [toAgentHostUri(URI.file('/remote/project'), agentHostAuthority('ws:host'))])
			),
			error
		);
	});

	test('does not replace an unexpected supported handoff failure with an empty window', async () => {
		const calls: string[] = [];
		const error = new Error('Remote resolver failed');
		instantiationService.stub(
			INativeHostService,
			new (class extends mock<INativeHostService>() {
				override async openWindow(toOpen?: IOpenEmptyWindowOptions | IWindowOpenable[]): Promise<void> {
					calls.push(Array.isArray(toOpen) ? 'workspace' : 'empty');
					throw error;
				}
			})()
		);
		await assert.rejects(instantiationService.invokeFunction(openSessionInVSCode, createSession('supported', true, [URI.file('/local/project')])), error);
		assert.deepStrictEqual(calls, ['workspace']);
	});
});

function createWindow(id: number): IOpenedMainWindow {
	return {
		id,
		title: `Window ${id}`,
		dirty: false
	};
}

/** A provider's session: created per its status, with no pane state; `folders` are its main chat's workspace. */
function createSession(id: string, isCreated: boolean, folders?: URI[], resource = URI.from({ scheme: 'test', path: `/${id}` })): ISession {
	const workspace = constObservable(
		folders
			? {
					uri: URI.from({ scheme: 'test', path: `/${id}/workspace` }),
					label: id,
					icon: Codicon.folder,
					folders: folders.map((folder, index) => ({
						root: folder,
						workingDirectory: folder,
						name: `Repository ${index + 1}`,
						description: undefined
					})),
					requiresWorkspaceTrust: false,
					isVirtualWorkspace: false
				}
			: undefined
	);
	const mainChat = new (class extends mock<IChat>() {
		override readonly resource = URI.from({ scheme: 'test', path: `/${id}/chat` });
		override readonly workspace = workspace;
	})();
	return new (class extends mock<ISession>() {
		override readonly resource = resource;
		override readonly providerId = 'test';
		override readonly status = constObservable(isCreated ? SessionStatus.Completed : SessionStatus.Untitled);
		override readonly mainChat = constObservable(mainChat);
	})();
}
