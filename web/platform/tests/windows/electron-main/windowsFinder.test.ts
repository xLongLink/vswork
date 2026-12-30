/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { FileAccess } from '@vswork/core/common/network.js';
import { join } from '@vswork/core/common/path.js';
import { extUriBiasedIgnorePathCase } from '@vswork/core/common/resources.js';
import { URI, UriDto } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { ICommandAction } from '../../../src/action/common/action.js';
import { NativeParsedArgs } from '../../../src/environment/common/argv.js';
import { FocusMode, IApplicationBadge } from '../../../src/native/common/native.js';
import { INativeWindowConfiguration } from '../../../src/window/common/window.js';
import { ICodeWindow, ILoadEvent, IWindowState } from '../../../src/window/electron-main/window.js';
import { findWindowOnFile, findWindowOnRequestedPath } from '../../../src/windows/electron-main/windowsFinder.js';
import { IWorkspaceIdentifier } from '../../../src/workspace/common/workspace.js';
import { toWorkspaceFolders } from '../../../src/workspaces/common/workspaces.js';

suite('WindowsFinder', () => {
    const fixturesFolder = FileAccess.asFileUri('vs/platform/windows/test/electron-main/fixtures').fsPath;

    const testWorkspace: IWorkspaceIdentifier = {
        id: Date.now().toString(),
        configPath: URI.file(join(fixturesFolder, 'workspaces.json'))
    };

    const testWorkspaceFolders = toWorkspaceFolders(
        [
            { path: join(fixturesFolder, 'vscode_workspace_1_folder') },
            { path: join(fixturesFolder, 'vscode_workspace_2_folder') }
        ],
        testWorkspace.configPath,
        extUriBiasedIgnorePathCase
    );
    const localWorkspaceResolver = (workspace: IWorkspaceIdentifier) =>
        asPromise(() => {
            return workspace === testWorkspace
                ? { id: testWorkspace.id, configPath: workspace.configPath, folders: testWorkspaceFolders }
                : undefined;
        });

    function createTestCodeWindow(options: {
        lastFocusTime: number;
        openedFolderUri?: URI;
        openedWorkspace?: IWorkspaceIdentifier;
    }): ICodeWindow {
        return new (class implements ICodeWindow {
            declare readonly webContents: Electron.WebContents;
            declare readonly projects: ICodeWindow['projects'];
            async closeProject(): Promise<void> {}
            readonly onWillLoad: Event<ILoadEvent> = Event.None;
            onDidMaximize = Event.None;
            onDidUnmaximize = Event.None;
            readonly onDidTriggerSystemContextMenu: Event<{ x: number; y: number }> = Event.None;
            readonly onDidSignalReady: Event<void> = Event.None;
            readonly onDidClose: Event<void> = Event.None;
            readonly onDidDestroy: Event<void> = Event.None;
            readonly onDidEnterFullScreen: Event<void> = Event.None;
            readonly onDidLeaveFullScreen: Event<void> = Event.None;
            whenClosedOrLoaded: Promise<void> = Promise.resolve();
            id: number = -1;
            win: Electron.BrowserWindow = null!;
            config: INativeWindowConfiguration | undefined;
            openedWorkspace = options.openedFolderUri
                ? { id: '', uri: options.openedFolderUri }
                : options.openedWorkspace;
            backupPath?: string | undefined;
            remoteAuthority?: string | undefined;
            iconPath?: URI | undefined;
            isExtensionDevelopmentHost = false;
            isExtensionTestHost = false;
            lastFocusTime = options.lastFocusTime;
            isFullScreen = false;
            isReady = true;
            assignmentContext: string | undefined;

            ready(): Promise<ICodeWindow> {
                throw new Error('Method not implemented.');
            }
            setReady(): void {
                throw new Error('Method not implemented.');
            }
            setAssignmentContext(_assignmentContext: string | undefined): void {
                throw new Error('Method not implemented.');
            }
            addTabbedWindow(_window: ICodeWindow): void {
                throw new Error('Method not implemented.');
            }
            load(_config: INativeWindowConfiguration, _options: { isReload?: boolean }): void {
                throw new Error('Method not implemented.');
            }
            reload(_cli?: NativeParsedArgs): void {
                throw new Error('Method not implemented.');
            }
            focus(_options?: { mode: FocusMode }): void {
                throw new Error('Method not implemented.');
            }
            close(): void {
                throw new Error('Method not implemented.');
            }
            getBounds(): Electron.Rectangle {
                throw new Error('Method not implemented.');
            }
            send(_channel: string, ..._args: unknown[]): void {
                throw new Error('Method not implemented.');
            }
            sendWhenReady(_channel: string, _token: CancellationToken, ..._args: unknown[]): void {
                throw new Error('Method not implemented.');
            }
            toggleFullScreen(): void {
                throw new Error('Method not implemented.');
            }
            handleTitleDoubleClick(): void {
                throw new Error('Method not implemented.');
            }
            setRepresentedFilename(_name: string): void {
                throw new Error('Method not implemented.');
            }
            getRepresentedFilename(): string | undefined {
                throw new Error('Method not implemented.');
            }
            setDocumentEdited(_edited: boolean): void {
                throw new Error('Method not implemented.');
            }
            isDocumentEdited(): boolean {
                throw new Error('Method not implemented.');
            }
            setApplicationBadge(_badge: IApplicationBadge | undefined): void {
                throw new Error('Method not implemented.');
            }
            updateTouchBar(_items: UriDto<ICommandAction>[][]): void {
                throw new Error('Method not implemented.');
            }
            serializeWindowState(): IWindowState {
                throw new Error('Method not implemented');
            }
            updateWindowControls(_options: {
                height?: number | undefined;
                backgroundColor?: string | undefined;
                foregroundColor?: string | undefined;
                dimmed?: boolean | undefined;
            }): void {
                throw new Error('Method not implemented.');
            }
            notifyZoomLevel(_level: number): void {
                throw new Error('Method not implemented.');
            }
            matches(_webContents: Electron.WebContents): boolean {
                throw new Error('Method not implemented.');
            }
            dispose(): void {}
        })();
    }

    const vscodeFolderWindow: ICodeWindow = createTestCodeWindow({
        lastFocusTime: 1,
        openedFolderUri: URI.file(join(fixturesFolder, 'vscode_folder'))
    });
    const lastActiveWindow: ICodeWindow = createTestCodeWindow({ lastFocusTime: 3, openedFolderUri: undefined });
    const noVscodeFolderWindow: ICodeWindow = createTestCodeWindow({
        lastFocusTime: 2,
        openedFolderUri: URI.file(join(fixturesFolder, 'no_vscode_folder'))
    });
    const windows: ICodeWindow[] = [vscodeFolderWindow, lastActiveWindow, noVscodeFolderWindow];

    test('New window without folder when no windows exist', async () => {
        assert.strictEqual(await findWindowOnFile([], URI.file('nonexisting'), localWorkspaceResolver), undefined);
        assert.strictEqual(
            await findWindowOnFile(
                [],
                URI.file(join(fixturesFolder, 'no_vscode_folder', 'file.txt')),
                localWorkspaceResolver
            ),
            undefined
        );
    });

    test('Existing window with folder', async () => {
        assert.strictEqual(
            await findWindowOnFile(
                windows,
                URI.file(join(fixturesFolder, 'no_vscode_folder', 'file.txt')),
                localWorkspaceResolver
            ),
            noVscodeFolderWindow
        );

        assert.strictEqual(
            await findWindowOnFile(
                windows,
                URI.file(join(fixturesFolder, 'vscode_folder', 'file.txt')),
                localWorkspaceResolver
            ),
            vscodeFolderWindow
        );

        const window: ICodeWindow = createTestCodeWindow({
            lastFocusTime: 1,
            openedFolderUri: URI.file(join(fixturesFolder, 'vscode_folder', 'nested_folder'))
        });
        assert.strictEqual(
            await findWindowOnFile(
                [window],
                URI.file(join(fixturesFolder, 'vscode_folder', 'nested_folder', 'subfolder', 'file.txt')),
                localWorkspaceResolver
            ),
            window
        );
    });

    test('More specific existing window wins', async () => {
        const window: ICodeWindow = createTestCodeWindow({
            lastFocusTime: 2,
            openedFolderUri: URI.file(join(fixturesFolder, 'no_vscode_folder'))
        });
        const nestedFolderWindow: ICodeWindow = createTestCodeWindow({
            lastFocusTime: 1,
            openedFolderUri: URI.file(join(fixturesFolder, 'no_vscode_folder', 'nested_folder'))
        });
        assert.strictEqual(
            await findWindowOnFile(
                [window, nestedFolderWindow],
                URI.file(join(fixturesFolder, 'no_vscode_folder', 'nested_folder', 'subfolder', 'file.txt')),
                localWorkspaceResolver
            ),
            nestedFolderWindow
        );
    });

    test('Workspace folder wins', async () => {
        const window: ICodeWindow = createTestCodeWindow({ lastFocusTime: 1, openedWorkspace: testWorkspace });
        assert.strictEqual(
            await findWindowOnFile(
                [window],
                URI.file(
                    join(fixturesFolder, 'vscode_workspace_2_folder', 'nested_vscode_folder', 'subfolder', 'file.txt')
                ),
                localWorkspaceResolver
            ),
            window
        );
    });

    test('Window on the requested path, not a restored one', () => {
        const workspaceWindow: ICodeWindow = createTestCodeWindow({ lastFocusTime: 4, openedWorkspace: testWorkspace });
        const usedWindows = [vscodeFolderWindow, noVscodeFolderWindow, workspaceWindow];
        const vscodeFolder = { id: '', uri: URI.file(join(fixturesFolder, 'vscode_folder')) };
        const file = URI.file(join(fixturesFolder, 'no_vscode_folder', 'file.txt'));
        const found = [
            findWindowOnRequestedPath(usedWindows, [{ workspace: vscodeFolder }], undefined),
            findWindowOnRequestedPath(usedWindows, [{ workspace: testWorkspace }], undefined),
            findWindowOnRequestedPath(usedWindows, [{ fileUri: file }], noVscodeFolderWindow),
            // A requested path that doesn't exist isn't resolved, so a single restored window must not be picked
            findWindowOnRequestedPath([vscodeFolderWindow], [], undefined),
            findWindowOnRequestedPath(
                usedWindows,
                [{ workspace: vscodeFolder }, { workspace: testWorkspace }],
                undefined
            )
        ];
        assert.deepStrictEqual(
            found.map((window) => (window ? usedWindows.indexOf(window) : -1)),
            [0, 2, 1, -1, -1]
        );
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});
