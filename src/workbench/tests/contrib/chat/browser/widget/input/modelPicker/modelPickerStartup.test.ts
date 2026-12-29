/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import * as dom from '@vswork/core/browser/dom.js';
import { Action } from '@vswork/core/common/actions.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { autorun, constObservable, observableValue } from '@vswork/core/common/observable.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IManagedSettingsService } from '@vswork/platform/policy/common/copilotManagedSettings.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { InMemoryStorageService, IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IUpdateService } from '@vswork/platform/update/common/update.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import {
    IWorkspaceTrustManagementService,
    IWorkspaceTrustRequestService
} from '@vswork/platform/workspace/common/workspaceTrust.js';

import {
    IChatPhoneInputPresenter,
    MobileChatInputCombinedPickerActionItem
} from '../../../../../../../src/contrib/chat/browser/widget/input/chatPhoneInputPresenter.js';
import { IModelPickerDelegate } from '../../../../../../../src/contrib/chat/browser/widget/input/modelPicker/modelPickerActionItem.js';
import { ModelPickerWidget } from '../../../../../../../src/contrib/chat/browser/widget/input/modelPicker/modelPickerWidget.js';
import { IModePickerDelegate } from '../../../../../../../src/contrib/chat/browser/widget/input/modePickerActionItem.js';
import { IChatMode } from '../../../../../../../src/contrib/chat/common/chatModes.js';
import {
    ILanguageModelChatMetadataAndIdentifier,
    ILanguageModelsService
} from '../../../../../../../src/contrib/chat/common/languageModels.js';
import {
    ChatEntitlement,
    IChatEntitlementService
} from '../../../../../../../src/services/chat/common/chatEntitlementService.js';
import { IWorkbenchEnvironmentService } from '../../../../../../../src/services/environment/common/environmentService.js';

function autoModel(fusion = false): ILanguageModelChatMetadataAndIdentifier {
    return {
        identifier: 'agent-host-copilotcli:auto',
        metadata: {
            extension: new ExtensionIdentifier('test.extension'),
            id: 'auto',
            name: fusion ? 'Copilot Fusion' : 'Auto',
            vendor: 'agent-host-copilotcli',
            modelGroup: { id: 'copilotcli' },
            version: '1',
            family: 'auto',
            maxInputTokens: 0,
            maxOutputTokens: 0,
            isDefaultForLocation: {},
            autoModelFusion: fusion,
            configurationSchema: {
                properties: {
                    tier: {
                        type: 'string',
                        group: 'navigation',
                        title: fusion ? 'Effort Level' : 'Optimize for',
                        enum: fusion ? ['balance', 'hydrafusion'] : ['efficiency', 'balance'],
                        enumItemLabels: fusion ? ['Standard', 'High'] : ['Efficiency', 'Balance'],
                        default: fusion ? 'balance' : 'efficiency'
                    }
                }
            }
        }
    };
}

suite('Model picker startup rendering', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    function createPickers(
        initial?: ILanguageModelChatMetadataAndIdentifier,
        source: 'cache' | 'registered' | 'providerCatalog' = 'cache'
    ) {
        const instantiationService = disposables.add(new TestInstantiationService());
        const changes = disposables.add(new Emitter<string>());
        const registered = new Map<string, ILanguageModelChatMetadataAndIdentifier['metadata']>();
        if (initial && source === 'registered') {
            registered.set(initial.identifier, initial.metadata);
        }
        let models = initial ? [initial] : [];
        const selected = observableValue<ILanguageModelChatMetadataAndIdentifier | undefined>('selected', initial);
        instantiationService.stub(ICommandService, {});
        instantiationService.stub(IOpenerService, {});
        instantiationService.stub(ITelemetryService, {});
        instantiationService.stub(ILanguageModelsService, {
            onDidChangeLanguageModels: changes.event,
            getLanguageModelIds: () => [...registered.keys()],
            lookupLanguageModel: (identifier) => registered.get(identifier),
            getVendors: () => [],
            getModelsControlManifest: () => ({ free: {}, paid: {} }),
            getModelConfiguration: () => undefined
        });
        instantiationService.stub(IProductService, { version: '1.147.0' });
        instantiationService.stub(IChatEntitlementService, {
            entitlement: ChatEntitlement.Pro,
            anonymous: false,
            hasByokModels: false,
            onDidChangeUsageBasedBilling: Event.None,
            onDidChangeEntitlement: Event.None,
            onDidChangeSentiment: Event.None,
            onDidChangeAnonymous: Event.None
        });
        instantiationService.stub(IUpdateService, {});
        instantiationService.stub(IUriIdentityService, {});
        instantiationService.stub(IDefaultAccountService, {});
        instantiationService.stub(IWorkspaceTrustManagementService, {
            workspaceTrustInitialized: Promise.resolve(),
            isWorkspaceTrusted: () => true,
            onDidChangeTrust: Event.None
        });
        instantiationService.stub(IWorkspaceTrustRequestService, {});
        instantiationService.stub(IStorageService, disposables.add(new InMemoryStorageService()));
        instantiationService.stub(IInstantiationService, instantiationService);
        instantiationService.stub(IConfigurationService, new TestConfigurationService());
        instantiationService.stub(IWorkbenchEnvironmentService, {});
        instantiationService.stub(IManagedSettingsService, {
            onDidChangeManagedSettings: Event.None,
            getManagedSettings: () => ({})
        });
        instantiationService.stub(IChatPhoneInputPresenter, {});

        const delegate: IModelPickerDelegate = {
            currentModel: selected,
            getModels: () => models,
            setModel: (value) => selected.set(value, undefined),
            getPresentationOptions: () => ({
                hasLiveModelCatalog: source === 'providerCatalog',
                showAutoModel: true,
                showManageModelsAction: false,
                showUnavailableFeatured: false,
                showModelIcon: false
            })
        };
        const container = dom.append(document.body, dom.$('div'));
        disposables.add(toDisposable(() => container.remove()));
        const desktop = disposables.add(instantiationService.createInstance(ModelPickerWidget, delegate));
        disposables.add(autorun((reader) => desktop.setSelectedModel(selected.read(reader))));
        desktop.render(dom.append(container, dom.$('div')));
        const mode = upcastPartial<IChatMode>({ label: constObservable('Agent'), icon: constObservable(undefined) });
        const modeDelegate = upcastPartial<IModePickerDelegate>({ currentMode: constObservable(mode) });
        const action = disposables.add(new Action('test.models', 'Models'));
        const phone = disposables.add(
            instantiationService.createInstance(MobileChatInputCombinedPickerActionItem, action, modeDelegate, delegate)
        );
        const phoneContainer = dom.append(container, dom.$('div'));
        phone.render(phoneContainer);

        return {
            publish(model: ILanguageModelChatMetadataAndIdentifier) {
                models = [model];
                registered.set(model.identifier, model.metadata);
                selected.set(model, undefined);
                changes.fire(model.metadata.vendor);
            },
            read() {
                const configuration = desktop.domNode?.querySelector<HTMLElement>('.model-picker-config');
                const phoneTrigger = phoneContainer.querySelector<HTMLElement>('.chat-phone-input-chip');
                return {
                    desktop: desktop.nameButton?.textContent,
                    desktopAria: desktop.nameButton?.ariaLabel,
                    configuration: configuration?.style.display === 'none' ? undefined : configuration?.textContent,
                    phone: phoneTrigger?.querySelector('.chat-input-picker-label')?.textContent,
                    phoneAria: phoneTrigger?.ariaLabel
                };
            }
        };
    }

    const pending = {
        desktop: 'Copilot Fusion',
        desktopAria: 'Models, Copilot Fusion',
        configuration: undefined,
        phone: 'Copilot Fusion',
        phoneAria: 'Pick Mode and Model, Agent, Copilot Fusion'
    };

    test('empty startup names Copilot Fusion without an effort readout', () => {
        assert.deepStrictEqual(createPickers().read(), pending);
    });

    test('cached legacy Auto hides Efficiency until live Fusion metadata arrives', () => {
        const pickers = createPickers(autoModel());
        const beforeDiscovery = pickers.read();
        pickers.publish(autoModel(true));
        assert.deepStrictEqual(
            { beforeDiscovery, afterDiscovery: pickers.read() },
            { beforeDiscovery: pending, afterDiscovery: { ...pending, configuration: 'Standard' } }
        );
    });

    test('live legacy Auto keeps its provider name and configuration', () => {
        assert.deepStrictEqual(createPickers(autoModel(), 'registered').read(), {
            desktop: 'Auto',
            desktopAria: 'Models, Auto',
            configuration: 'Efficiency',
            phone: 'Auto',
            phoneAria: 'Pick Mode and Model, Agent, Auto'
        });
    });

    test('Auto from a live provider catalog needs no language model registration', () => {
        const auto = autoModel();
        const catalogAuto = {
            identifier: 'auto',
            metadata: { ...auto.metadata, vendor: 'copilot', modelGroup: undefined, configurationSchema: undefined }
        };
        assert.deepStrictEqual(createPickers(catalogAuto, 'providerCatalog').read(), {
            desktop: 'Auto',
            desktopAria: 'Models, Auto',
            configuration: undefined,
            phone: 'Auto',
            phoneAria: 'Pick Mode and Model, Agent, Auto'
        });
    });

    test('a cached user-provided model named auto is not presented as Fusion', () => {
        const auto = autoModel();
        const custom = {
            ...auto,
            identifier: 'custom/auto',
            metadata: { ...auto.metadata, vendor: 'custom', modelGroup: { id: 'custom' }, name: 'My Auto' }
        };
        assert.deepStrictEqual(createPickers(custom).read(), {
            desktop: 'My Auto',
            desktopAria: 'Models, My Auto',
            configuration: 'Efficiency',
            phone: 'My Auto',
            phoneAria: 'Pick Mode and Model, Agent, My Auto'
        });
    });
});
