import { $, reset } from '@vswork/core/browser/dom.js';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { asPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationError, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Schemas } from '@vswork/core/common/network.js';
import { IProductConfiguration } from '@vswork/core/common/product.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { isRemoteDiagnosticError } from '@vswork/platform/diagnostics/common/diagnostics.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProcessService } from '@vswork/platform/process/common/process.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IUpdateService, StateType } from '@vswork/platform/update/common/update.js';
import { applyZoom } from '@vswork/platform/window/electron-browser/window.js';

import { IAuthenticationService } from '../../../services/authentication/common/authentication.js';
import { BaseIssueReporterService } from '../browser/baseIssueReporterService.js';
import { IssueReporterData as IssueReporterModelData } from '../browser/issueReporterModel.js';
import { IIssueFormService, IssueReporterData, IssueType } from '../common/issue.js';

// GitHub has let us know that we could up our limit here to 8k. We chose 7500 to play it safe.
// ref https://github.com/microsoft/vscode/issues/159191
const MAX_URL_LENGTH = 7500;

// Github API and issues on web has a limit of 65536. We chose 65500 to play it safe.
// ref https://github.com/github/issues/issues/12858
const MAX_GITHUB_API_LENGTH = 65500;

export class IssueReporter extends BaseIssueReporterService {
    private readonly processService: IProcessService;
    constructor(
        disableExtensions: boolean,
        data: IssueReporterData,
        os: { type: string; arch: string; release: string },
        product: IProductConfiguration,
        window: Window,
        @INativeHostService private readonly nativeHostService: INativeHostService,
        @IIssueFormService issueFormService: IIssueFormService,
        @IProcessService processService: IProcessService,
        @IThemeService themeService: IThemeService,
        @IFileService fileService: IFileService,
        @IFileDialogService fileDialogService: IFileDialogService,
        @IUpdateService private readonly updateService: IUpdateService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IAuthenticationService authenticationService: IAuthenticationService,
        @IOpenerService openerService: IOpenerService,
        @ILogService logService: ILogService
    ) {
        super(
            disableExtensions,
            data,
            os,
            product,
            window,
            false,
            undefined,
            issueFormService,
            themeService,
            fileService,
            fileDialogService,
            contextMenuService,
            authenticationService,
            openerService,
            logService
        );
        this.processService = processService;
        this.processService
            .getSystemInfo()
            .then((info) => {
                this.issueReporterModel.update({ systemInfo: info });
                this.receivedSystemInfo = true;

                this.updateSystemInfo(this.issueReporterModel.getData());
                this.updateButtonStates();
            })
            .catch(onUnexpectedError);
        if (this.data.issueType === IssueType.PerformanceIssue) {
            this.processService
                .getPerformanceInfo()
                .then((info) => {
                    this.updatePerformanceInfo(info as Partial<IssueReporterData>);
                })
                .catch(onUnexpectedError);
        }

        this.checkForUpdates()?.catch(onUnexpectedError);
        this.setEventHandlers();
        applyZoom(this.data.zoomLevel, this.window);
        this.updateExperimentsInfo(this.data.experiments);
        this.updateRestrictedMode(this.data.restrictedMode);
        this.updateInstallationPureMode(this.data.isInstallationPure);
    }

    private checkForUpdates(): Promise<void> {
        return asPromise(() => {
            const updateState = this.updateService.state;
            if (updateState.type === StateType.Ready || updateState.type === StateType.Downloaded) {
                this.needsUpdate = true;
                const includeAcknowledgement = this.getElementById('version-acknowledgements');
                const updateBanner = this.getElementById('update-banner');
                if (updateBanner && includeAcknowledgement) {
                    includeAcknowledgement.classList.remove('hidden');
                    updateBanner.classList.remove('hidden');
                    updateBanner.textContent = localize(
                        'updateAvailable',
                        'A new version of {0} is available.',
                        this.product.nameLong
                    );
                }
            }
        });
    }

    public override setEventHandlers(): void {
        super.setEventHandlers();

        this.addEventListener('issue-type', 'change', (event: Event) => {
            const issueType: IssueType = parseInt((<HTMLInputElement>event.target).value);
            this.issueReporterModel.update({ issueType: issueType });
            if (issueType === IssueType.PerformanceIssue && !this.receivedPerformanceInfo) {
                this.processService
                    .getPerformanceInfo()
                    .then((info) => {
                        this.updatePerformanceInfo(info as Partial<IssueReporterData>);
                    })
                    .catch(onUnexpectedError);
            }

            // Resets placeholder
            const descriptionTextArea = <HTMLInputElement>this.getElementById('issue-title');
            if (descriptionTextArea) {
                descriptionTextArea.placeholder = localize('undefinedPlaceholder', 'Please enter a title');
            }

            this.updateButtonStates();
            this.setSourceOptions();
            this.render();
        });
    }

    public override async submitToGitHub(
        issueTitle: string,
        issueBody: string,
        gitHubDetails: { owner: string; repositoryName: string }
    ): Promise<boolean> {
        if (issueBody.length > MAX_GITHUB_API_LENGTH) {
            const extensionData = this.issueReporterModel.getData().extensionData;
            if (extensionData) {
                issueBody = issueBody.replace(extensionData, '');
                const date = new Date();
                const formattedDate = date.toISOString().split('T')[0]; // YYYY-MM-DD
                const formattedTime = date.toTimeString().split(' ')[0].replace(/:/g, '-'); // HH-MM-SS
                const fileName = `extensionData_${formattedDate}_${formattedTime}.md`;
                try {
                    const downloadPath = await this.fileDialogService.showSaveDialog({
                        title: localize('saveExtensionData', 'Save Extension Data'),
                        availableFileSystems: [Schemas.file],
                        defaultUri: joinPath(await this.fileDialogService.defaultFilePath(Schemas.file), fileName)
                    });

                    if (downloadPath) {
                        await this.fileService.writeFile(downloadPath, VSBuffer.fromString(extensionData));
                    }
                } catch {
                    console.error('Writing extension data to file failed');
                    return false;
                }
            } else {
                console.error('Issue body too large to submit to GitHub');
                return false;
            }
        }
        return super.submitToGitHub(issueTitle, issueBody, gitHubDetails);
    }

    public override async createIssue(shouldCreate?: boolean, privateUri?: boolean): Promise<boolean> {
        const selectedExtension = this.issueReporterModel.getData().selectedExtension;
        // Short circuit if the extension provides a custom issue handler
        if (this.nonGitHubIssueUrl) {
            const url = this.getExtensionBugsUrl();
            if (url) {
                this.hasBeenSubmitted = true;
                await this.openerService.open(url, { openExternal: true });
                return true;
            }
        }

        if (!this.validateInputs()) {
            // If inputs are invalid, set focus to the first one and add listeners on them
            // to detect further changes
            const invalidInput = this.window.document.getElementsByClassName('invalid-input');
            if (invalidInput.length) {
                (<HTMLInputElement>invalidInput[0]).focus();
            }

            this.addEventListener('issue-title', 'input', (_) => {
                this.validateInput('issue-title');
            });

            this.addEventListener('description', 'input', (_) => {
                this.validateInput('description');
            });

            this.addEventListener('issue-source', 'change', (_) => {
                this.validateInput('issue-source');
            });

            if (this.issueReporterModel.fileOnExtension()) {
                this.addEventListener('extension-selector', 'change', (_) => {
                    this.validateInput('extension-selector');
                    this.validateInput('description');
                });
            }

            return false;
        }

        this.hasBeenSubmitted = true;

        const issueTitle = (<HTMLInputElement>this.getElementById('issue-title')).value;
        const issueBody = this.issueReporterModel.serialize();

        let issueUrl = privateUri ? this.getPrivateIssueUrl() : this.getIssueUrl();
        if (!issueUrl && selectedExtension?.uri) {
            const uri = URI.revive(selectedExtension.uri);
            issueUrl = uri.toString();
        } else if (!issueUrl) {
            console.error(`No ${privateUri ? 'private ' : ''}issue url found`);
            return false;
        }

        const gitHubDetails = this.parseGitHubUrl(issueUrl);

        const baseUrl = this.getIssueUrlWithTitle(
            (<HTMLInputElement>this.getElementById('issue-title')).value,
            issueUrl
        );
        let url = baseUrl + `&body=${encodeURIComponent(issueBody)}`;

        url = this.addTemplateToUrl(url, gitHubDetails?.owner, gitHubDetails?.repositoryName);

        if (this.data.githubAccessToken && gitHubDetails && shouldCreate) {
            if (await this.submitToGitHub(issueTitle, issueBody, gitHubDetails)) {
                return true;
            }
        }

        try {
            if (url.length > MAX_URL_LENGTH || issueBody.length > MAX_GITHUB_API_LENGTH) {
                url = await this.writeToClipboard(baseUrl, issueBody);
                url = this.addTemplateToUrl(url, gitHubDetails?.owner, gitHubDetails?.repositoryName);
            }
        } catch (_) {
            console.error('Writing to clipboard failed');
            return false;
        }

        await this.openerService.open(url, { openExternal: true });
        return true;
    }

    public override async writeToClipboard(baseUrl: string, issueBody: string): Promise<string> {
        const shouldWrite = await this.issueFormService.showClipboardDialog();
        if (!shouldWrite) {
            throw new CancellationError();
        }

        await this.nativeHostService.writeClipboardText(issueBody);

        return (
            baseUrl +
            `&body=${encodeURIComponent(localize('pasteData', 'We have written the needed data into your clipboard because it was too large to send. Please paste.'))}`
        );
    }

    private updateSystemInfo(state: IssueReporterModelData) {
        const target = this.window.document.querySelector<HTMLElement>('.block-system .block-info');

        if (target) {
            const systemInfo = state.systemInfo!;
            const renderedDataTable = $(
                'table',
                undefined,
                $('tr', undefined, $('td', undefined, 'CPUs'), $('td', undefined, systemInfo.cpus || '')),
                $(
                    'tr',
                    undefined,
                    $('td', undefined, 'GPU Status'),
                    $(
                        'td',
                        undefined,
                        Object.entries(systemInfo.gpuStatus as Record<string, unknown>)
                            .map(([key, value]) => `${key}: ${String(value)}`)
                            .join('\n')
                    )
                ),
                $('tr', undefined, $('td', undefined, 'Load (avg)'), $('td', undefined, systemInfo.load || '')),
                $('tr', undefined, $('td', undefined, 'Memory (System)'), $('td', undefined, systemInfo.memory)),
                $('tr', undefined, $('td', undefined, 'Process Argv'), $('td', undefined, systemInfo.processArgs)),
                $('tr', undefined, $('td', undefined, 'Screen Reader'), $('td', undefined, systemInfo.screenReader)),
                $('tr', undefined, $('td', undefined, 'VM'), $('td', undefined, systemInfo.vmHint))
            );
            reset(target, renderedDataTable);

            systemInfo.remoteData.forEach((remote) => {
                target.appendChild($<HTMLHRElement>('hr'));
                if (isRemoteDiagnosticError(remote)) {
                    const remoteDataTable = $(
                        'table',
                        undefined,
                        $('tr', undefined, $('td', undefined, 'Remote'), $('td', undefined, remote.hostName)),
                        $('tr', undefined, $('td', undefined, ''), $('td', undefined, remote.errorMessage))
                    );
                    target.appendChild(remoteDataTable);
                } else {
                    const remoteDataTable = $(
                        'table',
                        undefined,
                        $(
                            'tr',
                            undefined,
                            $('td', undefined, 'Remote'),
                            $(
                                'td',
                                undefined,
                                remote.latency
                                    ? `${remote.hostName} (latency: ${remote.latency.current.toFixed(2)}ms last, ${remote.latency.average.toFixed(2)}ms average)`
                                    : remote.hostName
                            )
                        ),
                        $('tr', undefined, $('td', undefined, 'OS'), $('td', undefined, remote.machineInfo.os)),
                        $(
                            'tr',
                            undefined,
                            $('td', undefined, 'CPUs'),
                            $('td', undefined, remote.machineInfo.cpus || '')
                        ),
                        $(
                            'tr',
                            undefined,
                            $('td', undefined, 'Memory (System)'),
                            $('td', undefined, remote.machineInfo.memory)
                        ),
                        $('tr', undefined, $('td', undefined, 'VM'), $('td', undefined, remote.machineInfo.vmHint))
                    );
                    target.appendChild(remoteDataTable);
                }
            });
        }
    }

    private updateRestrictedMode(restrictedMode: boolean) {
        this.issueReporterModel.update({ restrictedMode });
    }

    private updateInstallationPureMode(isInstallationPure: boolean) {
        this.issueReporterModel.update({ isInstallationPure });
    }

    private updateExperimentsInfo(experimentInfo: string | undefined) {
        this.issueReporterModel.update({ experimentInfo });
        const target = this.window.document.querySelector<HTMLElement>('.block-experiments .block-info');
        if (target) {
            target.textContent = experimentInfo
                ? experimentInfo
                : localize('noCurrentExperiments', 'No current experiments.');
        }
    }
}
