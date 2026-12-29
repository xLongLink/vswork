/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise, raceCancellation } from '@vswork/core/common/async.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import {
    asGitHubAccount,
    IDefaultAccount,
    MICROSOFT_DEFAULT_ACCOUNT_PROVIDER_ID
} from '@vswork/core/common/defaultAccount.js';
import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import { isCancellationError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import Severity from '@vswork/core/common/severity.js';
import { StopWatch } from '@vswork/core/common/stopwatch.js';
import { isObject, isUndefined } from '@vswork/core/common/types.js';
import { localize } from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ConfigurationTarget, IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import product from '@vswork/platform/product/common/product.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IProgressService, ProgressLocation } from '@vswork/platform/progress/common/progress.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IWorkspaceTrustManagementService } from '@vswork/platform/workspace/common/workspaceTrust.js';

import {
    addGitHubEnterpriseUri,
    getConfiguredGitHubEnterpriseUris,
    GheParseResultKind,
    gitHubEnterpriseUrisSetting,
    isValidGitHubEnterpriseUri,
    parseGheInstanceInput
} from '../../../../services/accounts/common/githubEnterprise.js';
import { IActivityService, ProgressBadge } from '../../../../services/activity/common/activity.js';
import {
    ChatEntitlement,
    ChatEntitlementContext,
    ChatEntitlementRequests,
    isProUser
} from '../../../../services/chat/common/chatEntitlementService.js';
import { ILifecycleService } from '../../../../services/lifecycle/common/lifecycle.js';
import { IExtensionsWorkbenchService } from '../../../extensions/common/extensions.js';
import { CHAT_OPEN_ACTION_ID } from '../actions/chatActions.js';
import { ChatViewContainerId, ChatViewId } from '../chat.js';
import {
    ChatSetupAnonymous,
    ChatSetupError,
    ChatSetupResultValue,
    ChatSetupStep,
    InstallChatClassification,
    InstallChatEvent,
    maybeEnableAuthExtension,
    refreshTokens
} from './chatSetup.js';

const defaultChat = {
    chatExtensionId: product.defaultChatAgent?.chatExtensionId ?? '',
    provider: product.defaultChatAgent?.provider ?? {
        default: { id: '', name: '' },
        enterprise: { id: '', name: '' },
        apple: { id: '', name: '' },
        google: { id: '', name: '' },
        microsoft: { id: '', name: '' }
    },
    providerUriSetting: product.defaultChatAgent?.providerUriSetting ?? 'github-enterprise.uri',
    completionsAdvancedSetting: product.defaultChatAgent?.completionsAdvancedSetting ?? ''
};

export interface IChatSetupControllerOptions {
    readonly forceSignIn?: boolean;
    readonly useSocialProvider?: string;
    readonly useEnterpriseProvider?: boolean;
    readonly additionalScopes?: readonly string[];
    readonly forceAnonymous?: ChatSetupAnonymous;
    readonly cancellationToken?: CancellationToken;
}

/** The Microsoft account a setup is for: the one the window is on, when the setup signs in with no provider of its own. */
function microsoftAccountOfWindow(
    options: IChatSetupControllerOptions,
    account: IDefaultAccount | null
): IDefaultAccount | undefined {
    return !options.forceSignIn && account?.authenticationProvider.id === MICROSOFT_DEFAULT_ACCOUNT_PROVIDER_ID
        ? account
        : undefined;
}

export class ChatSetupController extends Disposable {
    private readonly _onDidChange = this._register(new Emitter<void>());
    readonly onDidChange = this._onDidChange.event;

    private _step = ChatSetupStep.Initial;
    get step(): ChatSetupStep {
        return this._step;
    }

    constructor(
        private readonly context: ChatEntitlementContext,
        private readonly requests: ChatEntitlementRequests,
        @ITelemetryService private readonly telemetryService: ITelemetryService,
        @IExtensionsWorkbenchService
        private readonly extensionsWorkbenchService: IExtensionsWorkbenchService,
        @ILogService private readonly logService: ILogService,
        @IProgressService private readonly progressService: IProgressService,
        @IActivityService private readonly activityService: IActivityService,
        @ICommandService private readonly commandService: ICommandService,
        @IDialogService private readonly dialogService: IDialogService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @ILifecycleService private readonly lifecycleService: ILifecycleService,
        @IQuickInputService private readonly quickInputService: IQuickInputService,
        @IDefaultAccountService
        private readonly defaultAccountService: IDefaultAccountService,
        @IProductService private readonly productService: IProductService,
        @IWorkspaceTrustManagementService
        private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService
    ) {
        super();

        this.registerListeners();
    }

    private registerListeners(): void {
        this._register(this.context.onDidChange(() => this._onDidChange.fire()));
    }

    private setStep(step: ChatSetupStep): void {
        if (this._step === step) {
            return;
        }

        this._step = step;
        this._onDidChange.fire();
    }

    async setup(options: IChatSetupControllerOptions = {}): Promise<ChatSetupResultValue> {
        const watch = new StopWatch(false);
        const title = localize('setupChatProgress', 'Getting chat ready...');
        const store = new DisposableStore();
        const cancellation = store.add(new CancellationTokenSource(options.cancellationToken));
        store.add(
            this.activityService.showViewContainerActivity(ChatViewContainerId, {
                badge: new ProgressBadge(() => title)
            })
        );

        try {
            return await this.progressService.withProgress(
                { location: ProgressLocation.Window, command: CHAT_OPEN_ACTION_ID, title },
                () => this.doSetup({ ...options, cancellationToken: cancellation.token }, watch),
                () => cancellation.cancel()
            );
        } finally {
            store.dispose();
        }
    }

    private async doSetup(options: IChatSetupControllerOptions, watch: StopWatch): Promise<ChatSetupResultValue> {
        if (options.cancellationToken?.isCancellationRequested) {
            return undefined;
        }

        this.context.suspend(); // reduces flicker

        let success: ChatSetupResultValue;
        try {
            let entitlement: ChatEntitlement | undefined;

            let signIn: boolean;
            if (options.forceSignIn) {
                signIn = true; // forced to sign in
            } else if (this.context.state.entitlement === ChatEntitlement.Unknown) {
                if (options.forceAnonymous) {
                    signIn = false; // forced to anonymous without sign in
                } else {
                    signIn = true; // sign in since we are signed out
                }
            } else {
                signIn = false; // already signed in
            }

            if (signIn) {
                this.setStep(ChatSetupStep.SigningIn);
                const result = await this.signIn(options);
                if (!result) {
                    return undefined;
                }
                if (!result.defaultAccount) {
                    const provider =
                        options.useSocialProvider ??
                        (options.useEnterpriseProvider
                            ? defaultChat.provider.enterprise.id
                            : defaultChat.provider.default.id);
                    this.telemetryService.publicLog2<InstallChatEvent, InstallChatClassification>(
                        'commandCenter.chatInstall',
                        {
                            installResult: 'failedNotSignedIn',
                            installDuration: watch.elapsed(),
                            signUpErrorCode: undefined,
                            provider
                        }
                    );
                    return undefined; // treat as cancelled because signing in already triggers an error dialog
                }

                entitlement = result.entitlement;
            }

            if (options.cancellationToken?.isCancellationRequested) {
                return undefined;
            }

            // Await Install
            this.setStep(ChatSetupStep.Installing);
            success = await this.install(entitlement ?? this.context.state.entitlement, watch, options);
        } finally {
            this.setStep(ChatSetupStep.Initial);
            this.context.resume();
        }

        return success;
    }

    private async signIn(
        options: IChatSetupControllerOptions
    ): Promise<{ defaultAccount: IDefaultAccount | undefined; entitlement: ChatEntitlement | undefined } | undefined> {
        const authExtensionReEnabled = await maybeEnableAuthExtension(this.extensionsWorkbenchService, this.logService);
        if (authExtensionReEnabled) {
            refreshTokens(this.commandService);
        }
        if (options.cancellationToken?.isCancellationRequested) {
            return undefined;
        }

        let entitlements;
        let defaultAccount;
        let signInError: Error | undefined;
        try {
            const result = await raceCancellation(
                this.requests.signIn(options),
                options.cancellationToken ?? CancellationToken.None
            );
            if (!result) {
                return undefined;
            }
            ({ defaultAccount, entitlements } = result);
        } catch (e) {
            this.logService.error(`[chat setup] signIn: error ${e}`);
            signInError = e instanceof Error ? e : new Error(String(e));
        }

        if (options.cancellationToken?.isCancellationRequested) {
            return undefined;
        }

        if (!defaultAccount && !this.lifecycleService.willShutdown) {
            const { confirmed } = await this.dialogService.confirm({
                type: Severity.Error,
                message: localize(
                    'unknownSignInError',
                    'Failed to sign in to {0}. Would you like to try again?',
                    this.defaultAccountService.getDefaultAccountAuthenticationProvider().name
                ),
                detail: localize('unknownSignInErrorDetail', 'You must be signed in to use AI features.'),
                primaryButton: localize('retry', 'Retry')
            });

            if (confirmed) {
                return this.signIn(options);
            }
        }
        if (signInError) {
            throw new ChatSetupError(signInError, true);
        }

        return { defaultAccount, entitlement: entitlements?.entitlement };
    }

    private async install(
        entitlement: ChatEntitlement,
        watch: StopWatch,
        options: IChatSetupControllerOptions
    ): Promise<ChatSetupResultValue> {
        const wasRunning = this.context.state.completed && !this.context.state.disabled;
        let signUpResult: boolean | { errorCode: number } | undefined = undefined;
        const microsoftAccount = microsoftAccountOfWindow(options, this.defaultAccountService.currentDefaultAccount);

        let provider: string;
        if (options.forceAnonymous && entitlement === ChatEntitlement.Unknown) {
            provider = 'anonymous';
        } else if (microsoftAccount) {
            provider = microsoftAccount.authenticationProvider.id;
        } else {
            provider =
                options.useSocialProvider ??
                (options.useEnterpriseProvider ? defaultChat.provider.enterprise.id : defaultChat.provider.default.id);
        }

        try {
            if (
                !options.forceAnonymous && // User is not asking for anonymous access
                entitlement !== ChatEntitlement.Free && // User is not signed up to Copilot Free
                !isProUser(entitlement) && // User is not signed up for a Copilot subscription
                entitlement !== ChatEntitlement.Unavailable && // User is eligible for Copilot Free
                // A Microsoft account without a GitHub account has no GitHub session to sign up with. The GitHub account linked to it later is
                // an enterprise-managed one, and Copilot Free is assumed not to be offered to those, so no sign-up is missed when it arrives.
                !(microsoftAccount && !asGitHubAccount(microsoftAccount))
            ) {
                signUpResult = await this.requests.signUpFree();

                if (isUndefined(signUpResult)) {
                    this.telemetryService.publicLog2<InstallChatEvent, InstallChatClassification>(
                        'commandCenter.chatInstall',
                        {
                            installResult: 'failedNoSession',
                            installDuration: watch.elapsed(),
                            signUpErrorCode: undefined,
                            provider
                        }
                    );
                    return false; // unexpected
                }

                if (typeof signUpResult !== 'boolean' /* error */) {
                    this.telemetryService.publicLog2<InstallChatEvent, InstallChatClassification>(
                        'commandCenter.chatInstall',
                        {
                            installResult: 'failedSignUp',
                            installDuration: watch.elapsed(),
                            signUpErrorCode: signUpResult.errorCode,
                            provider
                        }
                    );
                }
            }

            await this.doInstallWithRetry();
        } catch (error) {
            this.logService.error(`[chat setup] install: error ${error}`);
            this.telemetryService.publicLog2<InstallChatEvent, InstallChatClassification>('commandCenter.chatInstall', {
                installResult: isCancellationError(error) ? 'cancelled' : 'failedInstall',
                installDuration: watch.elapsed(),
                signUpErrorCode: undefined,
                provider
            });
            return false;
        }

        if (
            typeof signUpResult === 'boolean' /* not an error case */ ||
            typeof signUpResult === 'undefined' /* already signed up */
        ) {
            this.telemetryService.publicLog2<InstallChatEvent, InstallChatClassification>('commandCenter.chatInstall', {
                installResult: wasRunning && !signUpResult ? 'alreadyInstalled' : 'installed',
                installDuration: watch.elapsed(),
                signUpErrorCode: undefined,
                provider
            });
        }

        if (wasRunning) {
            // We always trigger refresh of tokens to help the user
            // get out of authentication issues that can happen when
            // for example the sign-up ran after the extension tried
            // to use the authentication information to mint a token
            refreshTokens(this.commandService);
        }

        return true;
    }

    private async doInstallWithRetry(): Promise<void> {
        let error: Error | undefined;
        try {
            await this.doInstall();
        } catch (e) {
            this.logService.error(`[chat setup] install: error ${error}`);
            error = e as Error;
        }

        if (error) {
            if (!this.lifecycleService.willShutdown) {
                const { confirmed } = await this.dialogService.confirm({
                    type: Severity.Error,
                    message: localize(
                        'unknownSetupError',
                        'An error occurred while setting up chat. Would you like to try again?'
                    ),
                    detail: error && !isCancellationError(error) ? toErrorMessage(error) : undefined,
                    primaryButton: localize('retry', 'Retry')
                });

                if (confirmed) {
                    return this.doInstallWithRetry();
                }
            }

            throw error;
        }
    }

    private async doInstall(): Promise<void> {
        await this.extensionsWorkbenchService.install(
            defaultChat.chatExtensionId,
            {
                enable: true,
                isApplicationScoped: true, // install into all profiles
                isMachineScoped: false, // do not ask to sync
                installEverywhere: true, // install in local and remote
                installPreReleaseVersion: this.productService.quality !== 'stable'
            },
            ChatViewId
        );
    }

    async setupWithProvider(options: IChatSetupControllerOptions): Promise<ChatSetupResultValue> {
        if (options.cancellationToken?.isCancellationRequested) {
            return undefined;
        }

        const registry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
        registry.registerConfiguration({
            id: 'copilot.setup',
            type: 'object',
            properties: {
                [defaultChat.completionsAdvancedSetting]: {
                    type: 'object',
                    properties: { authProvider: { type: 'string' } }
                },
                [defaultChat.providerUriSetting]: { type: 'string' },
                [gitHubEnterpriseUrisSetting]: { type: 'array', items: { type: 'string' }, restricted: true }
            }
        });

        if (options.useEnterpriseProvider) {
            const success = await this.handleEnterpriseInstance(options.cancellationToken);
            if (!success) {
                this.telemetryService.publicLog2<InstallChatEvent, InstallChatClassification>(
                    'commandCenter.chatInstall',
                    {
                        installResult: 'failedEnterpriseSetup',
                        installDuration: 0,
                        signUpErrorCode: undefined,
                        provider: undefined
                    }
                );
                return success; // not properly configured, abort
            }
        }
        if (options.cancellationToken?.isCancellationRequested) {
            return undefined;
        }

        let existingAdvancedSetting = this.configurationService.inspect(defaultChat.completionsAdvancedSetting).user
            ?.value;
        if (!isObject(existingAdvancedSetting)) {
            existingAdvancedSetting = {};
        }

        if (options.useEnterpriseProvider) {
            await this.configurationService.updateValue(
                `${defaultChat.completionsAdvancedSetting}`,
                { ...existingAdvancedSetting, authProvider: defaultChat.provider.enterprise.id },
                ConfigurationTarget.USER
            );
        } else {
            await this.configurationService.updateValue(
                `${defaultChat.completionsAdvancedSetting}`,
                Object.keys(existingAdvancedSetting).length > 0
                    ? { ...existingAdvancedSetting, authProvider: undefined }
                    : undefined,
                ConfigurationTarget.USER
            );
        }

        return this.setup({ ...options, forceSignIn: true });
    }

    private async handleEnterpriseInstance(cancellationToken?: CancellationToken): Promise<ChatSetupResultValue> {
        while (!cancellationToken?.isCancellationRequested) {
            const uris = getConfiguredGitHubEnterpriseUris(
                this.configurationService,
                this.workspaceTrustManagementService.isWorkspaceTrusted(),
                defaultChat.providerUriSetting
            );
            const invalidUri = uris.find((uri) => !isValidGitHubEnterpriseUri(uri));
            const hasCloudInstance = uris.some((uri) => parseGheInstanceInput(uri).kind === GheParseResultKind.FullUri);
            if (hasCloudInstance && invalidUri === undefined) {
                return true;
            }

            const result = await this.quickInputService.input(
                {
                    prompt: localize(
                        'enterpriseInstance',
                        'What is your {0} instance?',
                        defaultChat.provider.enterprise.name
                    ),
                    placeHolder: localize(
                        'enterpriseInstancePlaceholder',
                        'i.e. "octocat" or "https://octocat.ghe.com"...'
                    ),
                    ignoreFocusLost: true,
                    value: invalidUri,
                    validateInput: (value) =>
                        asPromise(() => {
                            const parsed = parseGheInstanceInput(value);
                            if (parsed.kind === GheParseResultKind.SingleWord) {
                                return {
                                    content: localize('willResolveTo', 'Will resolve to {0}', parsed.resolvedUri),
                                    severity: Severity.Info
                                };
                            }
                            if (parsed.kind === GheParseResultKind.Invalid) {
                                return {
                                    content: localize(
                                        'invalidEnterpriseInstance2',
                                        'Enter a GHE.com instance name or HTTPS URL.'
                                    ),
                                    severity: Severity.Error
                                };
                            }
                            return undefined;
                        })
                },
                cancellationToken
            );

            if (!result || cancellationToken?.isCancellationRequested) {
                return undefined;
            }
            const parsed = parseGheInstanceInput(result);
            if (parsed.kind === GheParseResultKind.Empty || parsed.kind === GheParseResultKind.Invalid) {
                throw new Error(localize('invalidEnterpriseInstance2', 'Enter a GHE.com instance name or HTTPS URL.'));
            }
            await addGitHubEnterpriseUri(
                this.configurationService,
                parsed.resolvedUri,
                this.workspaceTrustManagementService.isWorkspaceTrusted(),
                defaultChat.providerUriSetting,
                invalidUri
            );
        }
        return undefined;
    }
}
