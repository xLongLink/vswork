/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { hashAsync } from '@vswork/core/common/hash.js';
import { isWindows } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { IDiagnosticsService, IWorkspaceInformation } from '@vswork/platform/diagnostics/common/diagnostics.js';
import {
    AllowedSecondLevelDomains,
    getDomainsOfRemotes
} from '@vswork/platform/extensionManagement/common/configRemotes.js';
import { IFileService, IFileStat } from '@vswork/platform/files/common/files.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IRequestService } from '@vswork/platform/request/common/request.js';
import { ITelemetryService, TelemetryLevel } from '@vswork/platform/telemetry/common/telemetry.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IWorkbenchContribution } from '../../../common/contributions.js';
import { ITextFileService } from '../../../services/textfile/common/textfiles.js';
import {
    getHashedRemotesFromConfig as baseGetHashedRemotesFromConfig,
    IWorkspaceTagsService,
    Tags
} from '../common/workspaceTags.js';

export async function getHashedRemotesFromConfig(text: string, stripEndingDotGit: boolean = false): Promise<string[]> {
    return baseGetHashedRemotesFromConfig(text, stripEndingDotGit, hashAsync);
}

export class WorkspaceTags implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.workspaceTags';

    constructor(
        @IFileService private readonly fileService: IFileService,
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @ITelemetryService private readonly telemetryService: ITelemetryService,
        @IRequestService private readonly requestService: IRequestService,
        @ITextFileService private readonly textFileService: ITextFileService,
        @IWorkspaceTagsService
        private readonly workspaceTagsService: IWorkspaceTagsService,
        @IDiagnosticsService
        private readonly diagnosticsService: IDiagnosticsService,
        @IProductService private readonly productService: IProductService,
        @INativeHostService private readonly nativeHostService: INativeHostService
    ) {
        if (this.telemetryService.telemetryLevel === TelemetryLevel.USAGE) {
            this.report()?.catch(onUnexpectedError);
        }
    }

    private report(): Promise<void> {
        return asPromise(() => {
            // Windows-only Edition Event
            this.reportWindowsEdition()?.catch(onUnexpectedError);

            // Workspace Tags
            this.workspaceTagsService.getTags().then(
                (tags) => this.reportWorkspaceTags(tags),
                (error) => onUnexpectedError(error)
            );

            // Cloud Stats
            this.reportCloudStats();

            this.reportProxyStats();

            this.getWorkspaceInformation()
                .then((stats) => this.diagnosticsService.reportWorkspaceStats(stats))
                .catch(onUnexpectedError);
        });
    }

    private async reportWindowsEdition(): Promise<void> {
        if (!isWindows) {
            return;
        }

        let value = await this.nativeHostService.windowsGetStringRegKey(
            'HKEY_LOCAL_MACHINE',
            'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion',
            'EditionID'
        );
        if (value === undefined) {
            value = 'Unknown';
        }

        this.telemetryService.publicLog2<
            { edition: string },
            {
                owner: 'sbatten';
                comment: 'Information about the Windows edition.';
                edition: {
                    classification: 'SystemMetaData';
                    purpose: 'BusinessInsight';
                    comment: 'The Windows edition.';
                };
            }
        >('windowsEdition', { edition: value });
    }

    private async getWorkspaceInformation(): Promise<IWorkspaceInformation> {
        const workspace = this.contextService.getWorkspace();
        const state = this.contextService.getWorkbenchState();
        const telemetryId = await this.workspaceTagsService.getTelemetryWorkspaceId(workspace, state);

        return {
            id: workspace.id,
            telemetryId,
            rendererSessionId: this.telemetryService.sessionId,
            folders: workspace.folders,
            transient: workspace.transient,
            configuration: workspace.configuration
        };
    }

    private reportWorkspaceTags(tags: Tags): void {
        /* __GDPR__
			"workspce.tags" : {
				"owner": "lramos15",
				"${include}": [
					"${WorkspaceTags}"
				]
			}
		*/
        this.telemetryService.publicLog('workspce.tags', tags);
    }

    private reportRemoteDomains(workspaceUris: URI[]): void {
        Promise.all<string[]>(
            workspaceUris.map((workspaceUri) => {
                const path = workspaceUri.path;
                const uri = workspaceUri.with({ path: `${path !== '/' ? path : ''}/.git/config` });
                return this.fileService.exists(uri).then((exists) => {
                    if (!exists) {
                        return [];
                    }
                    return this.textFileService.read(uri, { acceptTextOnly: true }).then(
                        (content) => getDomainsOfRemotes(content.value, AllowedSecondLevelDomains),
                        (_err) => [] // ignore missing or binary file
                    );
                });
            })
        ).then((domains) => {
            const set = domains.reduce(
                (set, list) => list.reduce((set, item) => set.add(item), set),
                new Set<string>()
            );
            const list: string[] = [];
            set.forEach((item) => list.push(item));
            /* __GDPR__
				"workspace.remotes" : {
					"owner": "lramos15",
					"domains" : { "classification": "SystemMetaData", "purpose": "FeatureInsight" }
				}
			*/
            this.telemetryService.publicLog('workspace.remotes', { domains: list.sort() });
        }, onUnexpectedError);
    }

    private reportRemotes(workspaceUris: URI[]): void {
        Promise.all<string[]>(
            workspaceUris.map((workspaceUri) => {
                return this.workspaceTagsService.getHashedRemotesFromUri(workspaceUri, true);
            })
        ).then(() => {}, onUnexpectedError);
    }

    /* __GDPR__FRAGMENT__
		"AzureTags" : {
			"node" : { "classification": "SystemMetaData", "purpose": "FeatureInsight", "isMeasurement": true }
		}
	*/
    private reportAzureNode(workspaceUris: URI[], tags: Tags): Promise<Tags> {
        // TODO: should also work for `node_modules` folders several levels down
        const uris = workspaceUris.map((workspaceUri) => {
            const path = workspaceUri.path;
            return workspaceUri.with({ path: `${path !== '/' ? path : ''}/node_modules` });
        });
        return this.fileService.resolveAll(uris.map((resource) => ({ resource }))).then(
            (results) => {
                const names = (<IFileStat[]>[])
                    .concat(...results.map((result) => (result.success ? result.stat!.children || [] : [])))
                    .map((c) => c.name);
                const referencesAzure = WorkspaceTags.searchArray(names, /azure/i);
                if (referencesAzure) {
                    tags.node = true;
                }
                return tags;
            },
            (_err) => {
                return tags;
            }
        );
    }

    private static searchArray(arr: string[], regEx: RegExp): boolean | undefined {
        return arr.some((v) => v.search(regEx) > -1) || undefined;
    }

    /* __GDPR__FRAGMENT__
		"AzureTags" : {
			"java" : { "classification": "SystemMetaData", "purpose": "FeatureInsight", "isMeasurement": true }
		}
	*/
    private reportAzureJava(workspaceUris: URI[], tags: Tags): Promise<Tags> {
        return Promise.all(
            workspaceUris.map((workspaceUri) => {
                const path = workspaceUri.path;
                const uri = workspaceUri.with({ path: `${path !== '/' ? path : ''}/pom.xml` });
                return this.fileService.exists(uri).then((exists) => {
                    if (!exists) {
                        return false;
                    }
                    return this.textFileService.read(uri, { acceptTextOnly: true }).then(
                        (content) => !!content.value.match(/azure/i),
                        (_err) => false
                    );
                });
            })
        ).then((javas) => {
            if (javas.indexOf(true) !== -1) {
                tags.java = true;
            }
            return tags;
        });
    }

    private reportAzure(uris: URI[]) {
        const tags = Object.create(null) as Tags;
        this.reportAzureNode(uris, tags)
            .then((tags) => {
                return this.reportAzureJava(uris, tags);
            })
            .then((tags) => {
                if (Object.keys(tags).length) {
                    /* __GDPR__
					"workspace.azure" : {
						"owner": "lramos15",
						"${include}": [
							"${AzureTags}"
						]
					}
				*/
                    this.telemetryService.publicLog('workspace.azure', tags);
                }
            })
            .then(undefined, onUnexpectedError);
    }

    private reportCloudStats(): void {
        const uris = this.contextService.getWorkspace().folders.map((folder) => folder.uri);
        if (uris.length && this.fileService) {
            this.reportRemoteDomains(uris);
            this.reportRemotes(uris);
            this.reportAzure(uris);
        }
    }

    private reportProxyStats() {
        const downloadUrl = this.productService.downloadUrl;
        if (!downloadUrl) {
            return;
        }
        this.requestService.resolveProxy(downloadUrl).catch(onUnexpectedError);
    }
}
