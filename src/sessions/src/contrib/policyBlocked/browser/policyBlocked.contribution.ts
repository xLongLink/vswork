/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveElement, isHTMLElement } from '@vswork/core/browser/dom.js';
import { asShownAccount } from '@vswork/core/common/defaultAccount.js';
import { Disposable, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { equals } from '@vswork/core/common/objects.js';
import { autorun } from '@vswork/core/common/observable.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    getManagedSupportUrl,
    IManagedSettingsService
} from '@vswork/platform/policy/common/copilotManagedSettings.js';
import { ManagedSettingsFreshnessState } from '@vswork/platform/policy/common/managedSettingsFreshness.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@vswork/workbench/common/contributions.js';
import { ChatConfiguration } from '@vswork/workbench/contrib/chat/common/constants.js';
import { IWorkbenchLayoutService } from '@vswork/workbench/services/layout/browser/layoutService.js';
import {
    AccountPolicyGateState,
    AccountPolicyGateUnsatisfiedReason,
    IAccountPolicyGateService
} from '@vswork/workbench/services/policies/common/accountPolicyService.js';
import { IManagedSettingsUpdateService } from '@vswork/workbench/services/policies/common/managedSettingsUpdate.js';

import {
    ISessionsBlockedOverlayOptions,
    SessionsBlockedReason,
    SessionsPolicyBlockedOverlay
} from './sessionsPolicyBlocked.js';

export class SessionsPolicyBlockedContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.sessionsPolicyBlocked';

    private readonly overlayRef = this._register(new MutableDisposable<SessionsPolicyBlockedOverlay>());
    private currentOptions: ISessionsBlockedOverlayOptions | undefined;

    constructor(
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IWorkbenchLayoutService
        private readonly layoutService: IWorkbenchLayoutService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IAccountPolicyGateService
        private readonly gateService: IAccountPolicyGateService,
        @IDefaultAccountService
        private readonly defaultAccountService: IDefaultAccountService,
        @IManagedSettingsUpdateService
        private readonly managedSettingsUpdateService: IManagedSettingsUpdateService,
        @IManagedSettingsService
        private readonly managedSettingsService: IManagedSettingsService
    ) {
        super();

        this._register(
            autorun((reader) => {
                this.managedSettingsUpdateService.updateInfo.read(reader);
                this.update();
            })
        );

        this._register(
            this.configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(ChatConfiguration.AgentEnabled)) {
                    this.update();
                }
            })
        );

        this._register(this.gateService.onDidChangeGateInfo(() => this.update()));
        this._register(this.managedSettingsService.onDidChangeManagedSettings(() => this.update()));
    }

    private update(): void {
        const updateInfo = this.managedSettingsUpdateService.updateInfo.get();
        if (updateInfo) {
            this.showOverlay({ reason: SessionsBlockedReason.UpdateRequired, updateInfo });
            return;
        }
        const gateInfo = this.gateService.gateInfo;
        const supportUrl = getManagedSupportUrl(this.managedSettingsService);

        // The gate forces chat.agent.enabled = false via restrictedValue when stably
        // Restricted. Suppress AgentDisabled in that case so users see the gate-specific
        // overlay (or the welcome screen for noAccount/wrongProvider) instead.
        const gateForcesAgentDisabled =
            gateInfo.state === AccountPolicyGateState.Restricted &&
            gateInfo.reason !== AccountPolicyGateUnsatisfiedReason.PolicyNotResolved;

        const agentEnabled = this.configurationService.getValue<boolean>(ChatConfiguration.AgentEnabled);
        if (agentEnabled === false && !gateForcesAgentDisabled) {
            this.showOverlay({ reason: SessionsBlockedReason.AgentDisabled, supportUrl });
            return;
        }

        if (gateInfo.state === AccountPolicyGateState.Restricted) {
            // Defer to the sessions welcome/walkthrough so the user signs in via the standard flow.
            if (
                gateInfo.reason === AccountPolicyGateUnsatisfiedReason.NoAccount ||
                gateInfo.reason === AccountPolicyGateUnsatisfiedReason.WrongProvider
            ) {
                this.overlayRef.clear();
                this.currentOptions = undefined;
                return;
            }

            if (gateInfo.reason === AccountPolicyGateUnsatisfiedReason.PolicyNotResolved) {
                this.showOverlay({ reason: SessionsBlockedReason.Loading });
            } else if (gateInfo.reason === AccountPolicyGateUnsatisfiedReason.ManagedSettingsRefresh) {
                const freshness = gateInfo.managedSettingsFreshness;
                this.showOverlay(
                    freshness?.state === ManagedSettingsFreshnessState.Blocked
                        ? { reason: SessionsBlockedReason.ManagedSettingsRefresh, freshness, supportUrl }
                        : { reason: SessionsBlockedReason.Loading }
                );
            } else {
                const accountName = asShownAccount(this.defaultAccountService.currentDefaultAccount)?.accountName;
                this.showOverlay({
                    reason: SessionsBlockedReason.AccountPolicyGate,
                    approvedOrganizations: gateInfo.approvedOrganizations,
                    accountName,
                    supportUrl
                });
            }
            return;
        }

        this.overlayRef.clear();
        this.currentOptions = undefined;
    }

    private showOverlay(options: ISessionsBlockedOverlayOptions): void {
        if (equals(this.currentOptions, options)) {
            return;
        }
        const previous = this.overlayRef.value;
        const focusAction = previous?.getFocusedAction();
        // Leave focus in a dialog or quick pick the overlay opened, such as link protection.
        const activeElement = getActiveElement();
        const focusInFollowUp =
            isHTMLElement(activeElement) && !!activeElement.closest('.monaco-dialog-modal-block, .quick-input-widget');
        const shouldFocus =
            options.reason === SessionsBlockedReason.UpdateRequired
                ? !previous || previous.hasFocus()
                : !focusInFollowUp;
        this.overlayRef.clear();
        this.currentOptions = options;

        this.overlayRef.value = this.instantiationService.createInstance(
            SessionsPolicyBlockedOverlay,
            this.layoutService.mainContainer,
            { ...options, shouldFocus, focusAction }
        );
    }
}

registerWorkbenchContribution2(
    SessionsPolicyBlockedContribution.ID,
    SessionsPolicyBlockedContribution,
    WorkbenchPhase.BlockRestore
);
