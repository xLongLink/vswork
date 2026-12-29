/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IExtensionRecommendationNotificationService } from '@vswork/platform/extensionRecommendations/common/extensionRecommendations.js';
import { ExtensionRecommendationNotificationServiceChannel } from '@vswork/platform/extensionRecommendations/common/extensionRecommendationsIpc.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '../../../browser/editor.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../common/contributions.js';
import { EditorExtensions, IEditorFactoryRegistry, IEditorSerializer } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { ShowRuntimeExtensionsAction } from '../browser/abstractRuntimeExtensionsEditor.js';
import { RuntimeExtensionsInput } from '../common/runtimeExtensionsInput.js';
import {
    DebugExtensionHostAndRendererAction,
    DebugExtensionHostInNewWindowAction,
    DebugExtensionsContribution,
    DebugRendererInNewWindowAction
} from './debugExtensionHostAction.js';
import { ExtensionHostProfileService } from './extensionProfileService.js';
import { CleanUpExtensionsFolderAction, OpenExtensionsFolderAction } from './extensionsActions.js';
import { ExtensionsAutoProfiler } from './extensionsAutoProfiler.js';
import {
    InstallRemoteExtensionsContribution,
    RemoteExtensionsInitializerContribution
} from './remoteExtensionsInit.js';
import {
    IExtensionHostProfileService,
    OpenExtensionHostProfileACtion,
    RuntimeExtensionsEditor,
    SaveExtensionHostProfileAction,
    StartExtensionHostProfileAction,
    StopExtensionHostProfileAction
} from './runtimeExtensionsEditor.js';

// Singletons
registerSingleton(IExtensionHostProfileService, ExtensionHostProfileService, InstantiationType.Delayed);

// Running Extensions Editor
Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(
        RuntimeExtensionsEditor,
        RuntimeExtensionsEditor.ID,
        localize('runtimeExtension', 'Running Extensions')
    ),
    [new SyncDescriptor(RuntimeExtensionsInput)]
);

class RuntimeExtensionsInputSerializer implements IEditorSerializer {
    canSerialize(_editorInput: EditorInput): boolean {
        return true;
    }
    serialize(_editorInput: EditorInput): string {
        return '';
    }
    deserialize(_instantiationService: IInstantiationService): EditorInput {
        return RuntimeExtensionsInput.instance;
    }
}

Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(
    RuntimeExtensionsInput.ID,
    RuntimeExtensionsInputSerializer
);

// Global actions

class ExtensionsContributions extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.extensions.nativeWorkbench';

    constructor(
        @IExtensionRecommendationNotificationService
        extensionRecommendationNotificationService: IExtensionRecommendationNotificationService,
        @ISharedProcessService sharedProcessService: ISharedProcessService
    ) {
        super();

        sharedProcessService.registerChannel(
            'extensionRecommendationNotification',
            new ExtensionRecommendationNotificationServiceChannel(extensionRecommendationNotificationService)
        );

        this._register(registerAction2(OpenExtensionsFolderAction));
        this._register(registerAction2(CleanUpExtensionsFolderAction));
    }
}

registerWorkbenchContribution2(ExtensionsContributions.ID, ExtensionsContributions, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(ExtensionsAutoProfiler.ID, ExtensionsAutoProfiler, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(
    RemoteExtensionsInitializerContribution.ID,
    RemoteExtensionsInitializerContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    InstallRemoteExtensionsContribution.ID,
    InstallRemoteExtensionsContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    DebugExtensionsContribution.ID,
    DebugExtensionsContribution,
    WorkbenchPhase.AfterRestored
);

// Register Commands

registerAction2(DebugExtensionHostInNewWindowAction);
registerAction2(DebugRendererInNewWindowAction);
registerAction2(DebugExtensionHostAndRendererAction);
registerAction2(StartExtensionHostProfileAction);
registerAction2(StopExtensionHostProfileAction);
registerAction2(SaveExtensionHostProfileAction);
registerAction2(OpenExtensionHostProfileACtion);
registerAction2(ShowRuntimeExtensionsAction);
