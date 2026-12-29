/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import './media/chatSessionPickerActionItem.css';
import * as dom from '@vswork/core/browser/dom.js';
import { getActiveWindow } from '@vswork/core/browser/dom.js';
import { renderIcon } from '@vswork/core/browser/ui/iconLabel/iconLabels.js';
import { IAction } from '@vswork/core/common/actions.js';
import { Event } from '@vswork/core/common/event.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { autorun } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ActionWidgetDropdownActionViewItem } from '@vswork/platform/actions/browser/actionWidgetDropdownActionViewItem.js';
import { IActionListItemHover } from '@vswork/platform/actionWidget/browser/actionList.js';
import { IActionWidgetService } from '@vswork/platform/actionWidget/browser/actionWidget.js';
import {
    IActionWidgetDropdownAction,
    IActionWidgetDropdownOptions
} from '@vswork/platform/actionWidget/browser/actionWidgetDropdown.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import { IChatEntitlementService } from '../../../../services/chat/common/chatEntitlementService.js';
import { IChatSessionProviderOptionGroup, IChatSessionProviderOptionItem } from '../../common/chatSessionsService.js';
import { getCompactCodicon } from '../chatIcons.js';
import { IChatInputPickerOptions, withChatInputPickerMotion } from '../widget/input/chatInputPickerActionItem.js';
import { getModelHoverContent } from '../widget/input/modelPicker/modelPickerHover.js';

export interface IChatSessionPickerDelegate {
    readonly onDidChangeOption: Event<IChatSessionProviderOptionItem>;
    getCurrentOption(): IChatSessionProviderOptionItem | undefined;
    setOption(option: IChatSessionProviderOptionItem): void;
    getOptionGroup(): IChatSessionProviderOptionGroup | undefined;
    getSessionResource: () => URI | undefined;
}

/**
 * Action view item for making an option selection for a contributed chat session
 * These options are provided by the relevant ChatSession Provider
 */
export class ChatSessionPickerActionItem extends ActionWidgetDropdownActionViewItem {
    protected currentOption: IChatSessionProviderOptionItem | undefined;
    protected container: HTMLElement | undefined;

    constructor(
        action: IAction,
        initialState: { group: IChatSessionProviderOptionGroup; item: IChatSessionProviderOptionItem | undefined },
        protected readonly delegate: IChatSessionPickerDelegate,
        protected readonly _pickerOptions: IChatInputPickerOptions | undefined,
        @IActionWidgetService actionWidgetService: IActionWidgetService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IKeybindingService keybindingService: IKeybindingService,
        @ICommandService protected readonly commandService: ICommandService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IChatEntitlementService
        private readonly chatEntitlementService: IChatEntitlementService,
        @IOpenerService private readonly openerService: IOpenerService
    ) {
        const { group, item } = initialState;
        const actionWithLabel: IAction = {
            ...action,
            label: item?.name || group.name,
            tooltip: item?.description ?? group.description ?? group.name,
            run: () => {}
        };

        const sessionPickerActionWidgetOptions: Omit<IActionWidgetDropdownOptions, 'label' | 'labelRenderer'> = {
            actionProvider: { getActions: () => this.getDropdownActions() },
            actionBarActionProvider: undefined,
            reporter: { id: group.id, name: `ChatSession:${group.name}`, includeOptions: false },
            getAnchor: () => this._getAnchorElement(),
            listOptions: withChatInputPickerMotion(undefined)
        };

        super(
            actionWithLabel,
            sessionPickerActionWidgetOptions,
            actionWidgetService,
            keybindingService,
            contextKeyService,
            telemetryService
        );
        this.currentOption = item;

        this._register(
            this.delegate.onDidChangeOption((newOption) => {
                this.currentOption = newOption;
                if (this.element) {
                    this.renderLabel(this.element);
                }
                this.updateEnabled();
            })
        );

        const pickerOptions = this._pickerOptions;
        if (pickerOptions) {
            this._register(
                autorun((reader) => {
                    pickerOptions.compact.read(reader);
                    if (this.element) {
                        this.renderLabel(this.element);
                    }
                })
            );
        }
    }

    /**
     * Returns the actions to show in the dropdown. Can be overridden by subclasses.
     */
    protected getDropdownActions(): IActionWidgetDropdownAction[] {
        // if locked, show the current option only
        const currentOption = this.delegate.getCurrentOption();
        if (currentOption?.locked) {
            return [this.createLockedOptionAction(currentOption)];
        }

        const group = this.delegate.getOptionGroup();
        if (!group) {
            return [];
        }

        const actions: IActionWidgetDropdownAction[] = group.items.map((optionItem) => {
            const isCurrent = optionItem.id === currentOption?.id;
            return {
                id: optionItem.id,
                enabled: !optionItem.locked,
                icon: optionItem.icon,
                checked: isCurrent,
                class: undefined,
                description: optionItem.description,
                tooltip: optionItem.description ?? optionItem.name,
                label: optionItem.name,
                hover: this._buildOptionHover(optionItem),
                run: () => {
                    this.delegate.setOption(optionItem);
                }
            } satisfies IActionWidgetDropdownAction;
        });

        // Add commands at the end in a separate section (only if there are options)
        if (group.commands?.length) {
            const addSeparator = actions.length > 0;
            for (const command of group.commands) {
                const args = command.arguments ? [...command.arguments] : [];
                const sessionResource = this.delegate.getSessionResource();
                if (sessionResource) {
                    args.unshift(sessionResource);
                }
                actions.push({
                    id: command.command,
                    enabled: true,
                    checked: false,
                    class: undefined,
                    description: undefined,
                    tooltip: command.tooltip ?? command.title,
                    label: command.title,
                    // Use category to create a separator before commands (only if there are options)
                    category: addSeparator ? { label: '', order: Number.MAX_SAFE_INTEGER } : undefined,
                    run: () => {
                        this.commandService.executeCommand(command.command, ...args)?.catch(onUnexpectedError);
                    }
                } satisfies IActionWidgetDropdownAction);
            }
        }

        return actions;
    }

    private _buildOptionHover(optionItem: IChatSessionProviderOptionItem): IActionListItemHover | undefined {
        if (optionItem.modelMetadata) {
            const isUBB = !!this.chatEntitlementService.quotas.usageBasedBilling;
            const syntheticModel = {
                identifier: optionItem.id,
                metadata: {
                    extension: new ExtensionIdentifier(''),
                    name: optionItem.modelMetadata.name,
                    id: optionItem.modelMetadata.id,
                    vendor: optionItem.modelMetadata.vendor ?? '',
                    version: optionItem.modelMetadata.version ?? '',
                    family: optionItem.modelMetadata.family ?? '',
                    tooltip: optionItem.modelMetadata.tooltip,
                    pricing: optionItem.modelMetadata.pricing,
                    multiplierNumeric: optionItem.modelMetadata.multiplierNumeric,
                    inputCost: optionItem.modelMetadata.inputCost,
                    outputCost: optionItem.modelMetadata.outputCost,
                    cacheCost: optionItem.modelMetadata.cacheCost,
                    cacheWriteCost: optionItem.modelMetadata.cacheWriteCost,
                    longContextInputCost: optionItem.modelMetadata.longContextInputCost,
                    longContextOutputCost: optionItem.modelMetadata.longContextOutputCost,
                    longContextCacheCost: optionItem.modelMetadata.longContextCacheCost,
                    longContextCacheWriteCost: optionItem.modelMetadata.longContextCacheWriteCost,
                    priceCategory: optionItem.modelMetadata.priceCategory,
                    promo: optionItem.modelMetadata.promo,
                    maxInputTokens: optionItem.modelMetadata.maxInputTokens ?? 0,
                    maxOutputTokens: optionItem.modelMetadata.maxOutputTokens ?? 0,
                    maxContextWindowTokens: optionItem.modelMetadata.maxContextWindowTokens,
                    capabilities: optionItem.modelMetadata.capabilities
                        ? {
                              vision: optionItem.modelMetadata.capabilities.vision,
                              toolCalling: optionItem.modelMetadata.capabilities.toolCalling
                          }
                        : undefined,
                    isDefaultForLocation: {}
                }
            };
            const hover = getModelHoverContent(syntheticModel, isUBB, undefined, this.openerService);
            if (hover) {
                return { content: hover.element, disposable: hover.disposable };
            }
        }
        if (optionItem.tooltip) {
            return { content: optionItem.tooltip };
        }
        return undefined;
    }

    /**
     * Creates a disabled action for a locked option.
     */
    protected createLockedOptionAction(option: IChatSessionProviderOptionItem): IActionWidgetDropdownAction {
        return {
            id: option.id,
            enabled: false,
            icon: option.icon,
            checked: true,
            class: undefined,
            description: option.description,
            tooltip: option.description ?? option.name,
            label: option.name,
            run: () => {}
        };
    }

    /**
     * Returns the anchor element for the dropdown.
     * Falls back to the overflow anchor if this element is not in the DOM.
     */
    private _getAnchorElement(): HTMLElement {
        if (this.element && getActiveWindow().document.contains(this.element)) {
            return this.element;
        }
        return this._pickerOptions?.getOverflowAnchor?.() ?? this.element!;
    }

    protected override renderLabel(element: HTMLElement): IDisposable | null {
        const domChildren = [];
        element.classList.add('chat-session-option-picker');
        const group = this.delegate.getOptionGroup();
        const compact = this._pickerOptions?.compact.get() ?? false;
        element.classList.toggle('compact', compact);
        const label =
            this.currentOption?.name ?? group?.description ?? localize('chat.sessionPicker.label', 'Pick Option');
        // If the current option is the default and has an icon, collapse the text and show only the icon
        const isDefaultWithIcon = this.currentOption?.default && this.currentOption?.icon;
        element.classList.toggle('icon-only', compact && !!this.currentOption?.icon);

        if (this.currentOption?.icon) {
            domChildren.push(renderIcon(getCompactCodicon(this.currentOption.icon)));
        }

        if (!isDefaultWithIcon && (!compact || !this.currentOption?.icon)) {
            domChildren.push(dom.$('span.chat-session-option-label', undefined, label));
        }

        dom.reset(element, ...domChildren);
        this.setAriaLabelAttributes(element);
        element.ariaLabel = label;
        return null;
    }

    override render(container: HTMLElement): void {
        this.container = container;
        super.render(container);
        container.classList.add(this.getContainerClass());

        // Set initial locked state on container
        if (this.currentOption?.locked) {
            container.classList.add('locked');
        }
    }

    /**
     * Returns the CSS class to add to the container. Can be overridden by subclasses.
     */
    protected getContainerClass(): string {
        return 'chat-sessionPicker-item';
    }

    protected override updateEnabled(): void {
        const originalEnabled = this.action.enabled;
        if (this.currentOption?.locked) {
            this.action.enabled = false;
        }
        super.updateEnabled();
        this.action.enabled = originalEnabled;
        if (this.container) {
            this.container.classList.toggle('locked', !!this.currentOption?.locked);
        }
    }
}
