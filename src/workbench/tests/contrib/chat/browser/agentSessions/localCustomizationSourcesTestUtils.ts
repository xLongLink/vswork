/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { ResourceSet } from '@vswork/core/common/map.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { IAllowedMcpServersService } from '@vswork/platform/mcp/common/mcpManagement.js';

import { AgentHostClientCustomizationsService } from '../../../../../src/contrib/chat/browser/agentSessions/agentHost/agentHostClientCustomizationsService.js';
import { IAgentPluginService } from '../../../../../src/contrib/chat/common/plugins/agentPluginService.js';
import { PromptsType } from '../../../../../src/contrib/chat/common/promptSyntax/promptTypes.js';
import { type IAgenticSkillsService } from '../../../../../src/contrib/chat/common/promptSyntax/service/agenticSkillsService.js';
import { type IChatExtensionCustomizationsService } from '../../../../../src/contrib/chat/common/promptSyntax/service/chatExtensionCustomizationsService.js';
import {
    type IBuiltinPromptPath,
    type IExtensionPromptPath,
    type IPromptPath,
    type IPromptsService,
    PromptsStorage
} from '../../../../../src/contrib/chat/common/promptSyntax/service/promptsService.js';
import { IMcpService } from '../../../../../src/contrib/mcp/common/mcpTypes.js';
import { IConfigurationResolverService } from '../../../../../src/services/configurationResolver/common/configurationResolver.js';
import { IWorkbenchEnvironmentService } from '../../../../../src/services/environment/common/environmentService.js';
import { IExtensionService } from '../../../../../src/services/extensions/common/extensions.js';

/** The services that discover the client's customization files. */
export interface ILocalCustomizationSources {
    readonly promptsService: IPromptsService;
    readonly extensionCustomizations: IChatExtensionCustomizationsService;
    readonly agenticSkills: IAgenticSkillsService;
}

/**
 * Creates customization sources that serve the given files, keyed by `${type}/${storage}`, from the service that owns
 * each storage: extension files from the extension service, built-in skills from the agentic skills service, and the
 * rest from the prompts service.
 */
export function makeLocalCustomizationSources(
    files: ReadonlyMap<string, readonly IPromptPath[]>,
    disabledPromptFiles: ReadonlyMap<PromptsType, ResourceSet> = new Map()
): ILocalCustomizationSources {
    return {
        promptsService: upcastPartial<IPromptsService>({
            onDidChangeCustomAgents: Event.None,
            onDidChangeSlashCommands: Event.None,
            onDidChangeSkills: Event.None,
            onDidChangeInstructions: Event.None,
            listPromptFilesForStorage(type: PromptsType, storage: PromptsStorage): Promise<readonly IPromptPath[]> {
                return asPromise(() => {
                    return files.get(`${type}/${storage}`) ?? [];
                });
            }
        }),
        extensionCustomizations: upcastPartial<IChatExtensionCustomizationsService>({
            onDidChange: Event.None,
            getExtensionPromptFiles(type: PromptsType) {
                return asPromise(() => {
                    return (files.get(`${type}/${PromptsStorage.extension}`) ?? []) as IExtensionPromptPath[];
                });
            }
        }),
        agenticSkills: upcastPartial<IAgenticSkillsService>({
            onDidChange: Event.None,
            getSkills() {
                return asPromise(() => {
                    return (files.get(`${PromptsType.skill}/${PromptsStorage.builtIn}`) ?? []) as IBuiltinPromptPath[];
                });
            },
            getDisabledSkills: () => disabledPromptFiles.get(PromptsType.skill) ?? new ResourceSet()
        })
    };
}

/** Creates the client customizations service over the given sources; omitted services contribute nothing. */
export function createClientCustomizationsService(
    sources: ILocalCustomizationSources,
    services: {
        readonly agentPluginService?: IAgentPluginService;
        readonly mcpService?: IMcpService;
        readonly configurationResolverService?: IConfigurationResolverService;
        readonly remoteAuthority?: string | null;
        readonly allowedMcpServersService?: IAllowedMcpServersService;
        readonly extensionService?: IExtensionService;
    } = {}
): AgentHostClientCustomizationsService {
    return new AgentHostClientCustomizationsService(
        sources.promptsService,
        sources.extensionCustomizations,
        sources.agenticSkills,
        services.agentPluginService ?? upcastPartial<IAgentPluginService>({ plugins: constObservable([]) }),
        services.mcpService ?? upcastPartial<IMcpService>({ servers: constObservable([]) }),
        services.configurationResolverService ?? upcastPartial<IConfigurationResolverService>({}),
        upcastPartial<IWorkbenchEnvironmentService>({ remoteAuthority: services.remoteAuthority ?? undefined }),
        services.allowedMcpServersService ?? {
            _serviceBrand: undefined,
            onDidChangeAllowedMcpServers: Event.None,
            hasManagedAllowlist: false,
            isAllowed: () => true,
            isServerAllowedBeforeResolution: () => true,
            isServerAllowed: () => true,
            getServerPolicyVariableValues: () => []
        },
        services.extensionService ?? upcastPartial<IExtensionService>({ extensions: [] })
    );
}
