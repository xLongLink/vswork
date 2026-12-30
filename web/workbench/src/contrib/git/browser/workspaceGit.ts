/* SPDX-License-Identifier: MIT */

import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, observableValue } from '@vswork/core/common/observable.js';
import { basename, joinPath } from '@vswork/core/common/resources.js';
import { ResourceTree } from '@vswork/core/common/resourceTree.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '../../../services/environment/browser/environmentService.js';
import { ISCMProvider, ISCMResource, ISCMResourceGroup, ISCMService } from '../../scm/common/scm.js';

class WorkspaceGit extends Disposable {
    constructor(
        @IBrowserWorkbenchEnvironmentService environment: IBrowserWorkbenchEnvironmentService,
        @IWorkspaceContextService context: IWorkspaceContextService,
        @ISCMService scm: ISCMService,
        @IModelService models: IModelService,
        @IEditorService editors: IEditorService,
        @ILogService log: ILogService
    ) {
        super();
        const files = environment.options?.workspaceFileSystem;
        const root = context.getWorkspace().folders[0]?.uri;
        if (!files || !environment.options?.workspaceTerminal || root?.scheme !== 'vswork') {
            return;
        }
        const changed = this._register(new Emitter<void>());
        const count = observableValue('gitChanges', 0);
        const groups: ISCMResourceGroup[] = [];
        const provider: ISCMProvider = {
            id: 'vswork.git',
            providerId: 'vswork.git',
            label: 'Git',
            name: basename(root),
            rootUri: root,
            groups,
            count,
            onDidChangeResources: changed.event,
            onDidChangeResourceGroups: changed.event,
            inputBoxTextModel: this._register(models.createModel('', null, root.with({ scheme: 'vscode-scm' }))),
            activeRepositoryName: constObservable(basename(root)),
            contextValue: constObservable(undefined),
            commitTemplate: constObservable(''),
            artifactProvider: constObservable(undefined),
            historyProvider: constObservable(undefined),
            actionButton: constObservable(undefined),
            statusBarCommands: constObservable(undefined),
            getOriginalResource: () => Promise.resolve(null),
            dispose() {}
        };
        let registered = false;
        const refresh = async (op: 'status' | 'stage' | 'unstage', uri?: URI) => {
            const changes = await files.git(op, uri);
            if (this._store.isDisposed) {
                return;
            }
            groups.length = 0;
            for (const index of [true, false]) {
                const resources: ISCMResource[] = [];
                const group: ISCMResourceGroup = {
                    id: index ? 'index' : 'working',
                    provider,
                    resources,
                    label: index ? localize('staged', 'Staged Changes') : localize('changes', 'Changes'),
                    contextValue: undefined,
                    hideWhenEmpty: true,
                    onDidChange: Event.None,
                    onDidChangeResources: changed.event,
                    multiDiffEditorEnableViewChanges: false,
                    get resourceTree() {
                        const tree = new ResourceTree<ISCMResource, ISCMResourceGroup>(this, root);
                        for (const resource of resources) {
                            tree.add(resource.sourceUri, resource);
                        }
                        return tree;
                    }
                };
                for (const item of changes) {
                    const state = index ? item.index : item.working;
                    if (state === ' ' || (index && state === '?')) {
                        continue;
                    }
                    const sourceUri = joinPath(root, item.path);
                    resources.push({
                        resourceGroup: group,
                        sourceUri,
                        contextValue: state,
                        decorations: { strikeThrough: state === 'D', tooltip: state },
                        command: undefined,
                        multiDiffEditorOriginalUri: undefined,
                        multiDiffEditorModifiedUri: undefined,
                        async open(preserveFocus) {
                            if (state !== 'D') {
                                await editors.openEditor({ resource: sourceUri, options: { preserveFocus } });
                            }
                        }
                    });
                }
                if (resources.length) {
                    groups.push(group);
                }
            }
            count.set(changes.length, undefined);
            if (!registered) {
                const repository = this._register(scm.registerSCMProvider(provider));
                repository.input.visible = false;
                registered = true;
            }
            changed.fire();
        };
        const schedule = this._register(
            new RunOnceScheduler(() => {
                refresh('status').catch((error) => log.debug('Git status', error));
            }, 350)
        );
        this._register(files.onDidChangeFile(() => schedule.schedule()));
        schedule.schedule(0);
        for (const [op, title, icon, group] of [
            ['stage', localize('stage', 'Stage Changes'), Codicon.add, 'working'],
            ['unstage', localize('unstage', 'Unstage Changes'), Codicon.remove, 'index'],
            ['status', localize('refresh', 'Refresh'), Codicon.refresh, undefined]
        ] as const) {
            const id = `vswork.git.${op}`;
            this._register(
                CommandsRegistry.registerCommand(id, async (_accessor, ...resources: ISCMResource[]) => {
                    if (op === 'status') {
                        return refresh(op);
                    }
                    for (const resource of resources) {
                        if (resource.resourceGroup.provider === provider) {
                            await refresh(op, resource.sourceUri);
                        }
                    }
                })
            );
            this._register(
                MenuRegistry.appendMenuItem(group ? MenuId.SCMResourceContext : MenuId.SCMTitle, {
                    command: { id, title, icon },
                    group: group ? 'inline' : 'navigation',
                    when: ContextKeyExpr.and(
                        ContextKeyExpr.equals('scmProvider', provider.providerId),
                        group ? ContextKeyExpr.equals('scmResourceGroup', group) : undefined
                    )
                })
            );
        }
    }
}

registerWorkbenchContribution2('vswork.workspaceGit', WorkspaceGit, WorkbenchPhase.AfterRestored);
