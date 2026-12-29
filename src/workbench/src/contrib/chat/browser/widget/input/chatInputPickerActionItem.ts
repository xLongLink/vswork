/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/chatInputPicker.css';
import { $, addDisposableListener, EventType, getActiveWindow, getWindow, reset } from '@vswork/core/browser/dom.js';
import { renderIcon } from '@vswork/core/browser/ui/iconLabel/iconLabels.js';
import { IAction } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { AnchorPosition } from '@vswork/core/common/layout.js';
import { DisposableStore, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { autorun, IObservable } from '@vswork/core/common/observable.js';
import { ActionWidgetDropdownActionViewItem } from '@vswork/platform/actions/browser/actionWidgetDropdownActionViewItem.js';
import { IActionListOptions } from '@vswork/platform/actionWidget/browser/actionList.js';
import { IActionWidgetService } from '@vswork/platform/actionWidget/browser/actionWidget.js';
import {
    IActionWidgetDropdownOptions,
    withActionWidgetDropdownMotion
} from '@vswork/platform/actionWidget/browser/actionWidgetDropdown.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import { IChatExecuteActionContext } from '../../actions/chatExecuteActions.js';

export interface IChatInputPickerOptions {
    /**
     * Provides a fallback anchor element when the picker's own element
     * is not available in the DOM (e.g., when inside an overflow menu).
     */
    readonly getOverflowAnchor?: () => HTMLElement | undefined;

    readonly actionContext?: IChatExecuteActionContext;

    readonly compact: IObservable<boolean>;

    readonly minimal?: IObservable<boolean>;

    readonly listOptions?: IActionListOptions;

    /** Context view layer used when the picker is hosted inside another context view. */
    readonly contextViewLayer?: number;
}

export function withChatInputPickerMotion(listOptions: IActionListOptions | undefined): IActionListOptions {
    return { ...withActionWidgetDropdownMotion(listOptions), anchorPosition: AnchorPosition.ABOVE };
}

export function renderModelChipChevron(): HTMLElement {
    const chevron = renderIcon(Codicon.chevronDown);
    chevron.classList.add('chat-phone-input-chip-chevron');
    chevron.ariaHidden = 'true';
    return chevron;
}

export function renderChatInputPickerSplit(
    container: HTMLElement,
    primaryButton = $('a'),
    secondaryButton = $('a')
): { primaryButton: HTMLElement; secondaryButton: HTMLElement } {
    container.classList.add('chat-input-picker-split');
    container.role = 'group';
    container.tabIndex = -1;
    container.removeAttribute('aria-haspopup');
    container.removeAttribute('aria-expanded');
    primaryButton.classList.add('chat-input-picker-split-button', 'chat-input-picker-split-primary');
    secondaryButton.classList.add('chat-input-picker-split-button', 'chat-input-picker-split-secondary');
    for (const button of [primaryButton, secondaryButton]) {
        button.role = 'button';
        button.tabIndex = container.ariaDisabled === 'true' ? -1 : 0;
        button.ariaDisabled = container.ariaDisabled;
        button.ariaHasPopup ??= 'true';
        button.ariaExpanded ??= 'false';
    }
    if (primaryButton.parentElement !== container || secondaryButton.parentElement !== container) {
        reset(container, primaryButton, secondaryButton);
    }
    return { primaryButton, secondaryButton };
}

export function trackChatInputPickerFocus(container: HTMLElement): IDisposable {
    const store = new DisposableStore();
    const targetWindow = getWindow(container);
    container.classList.add('chat-input-picker-focus-scope');
    // Popup focus restoration can inherit :focus-visible from an input even after a pointer dismissal.
    store.add(
        addDisposableListener(
            targetWindow,
            EventType.POINTER_DOWN,
            () => container.classList.add('pointer-focus'),
            true
        )
    );
    store.add(
        addDisposableListener(targetWindow, EventType.KEY_DOWN, () => container.classList.remove('pointer-focus'), true)
    );
    store.add(toDisposable(() => container.classList.remove('chat-input-picker-focus-scope', 'pointer-focus')));
    return store;
}

/**
 * Base class for chat input picker action items (model picker, mode picker, session target picker).
 * Provides common anchor resolution logic for dropdown positioning.
 */
export abstract class ChatInputPickerActionViewItem extends ActionWidgetDropdownActionViewItem {
    private _externalAnchor: HTMLElement | undefined;

    constructor(
        action: IAction,
        actionWidgetOptions: Omit<IActionWidgetDropdownOptions, 'label' | 'labelRenderer'>,
        protected readonly pickerOptions: IChatInputPickerOptions,
        @IActionWidgetService actionWidgetService: IActionWidgetService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @ITelemetryService telemetryService: ITelemetryService
    ) {
        const listOptionsProvider =
            actionWidgetOptions.listOptions === undefined ? actionWidgetOptions.listOptionsProvider : undefined;
        const optionsWithAnchor: Omit<IActionWidgetDropdownOptions, 'label' | 'labelRenderer'> = {
            ...actionWidgetOptions,
            getAnchor: () => this.getAnchorElement(),
            listOptions: listOptionsProvider ? undefined : withChatInputPickerMotion(actionWidgetOptions.listOptions),
            listOptionsProvider: listOptionsProvider
                ? { getListOptions: () => withChatInputPickerMotion(listOptionsProvider.getListOptions()) }
                : undefined
        };

        super(action, optionsWithAnchor, actionWidgetService, keybindingService, contextKeyService, telemetryService);

        this._register(
            autorun((reader) => {
                const compact = this.pickerOptions.compact.read(reader);
                if (this.element) {
                    this.element.classList.toggle('compact', compact);
                    this.renderLabel(this.element);
                }
            })
        );
    }

    /**
     * Returns the anchor element for the dropdown.
     * Falls back to the overflow anchor if this element is not in the DOM.
     */
    protected getAnchorElement(): HTMLElement {
        if (this._externalAnchor?.isConnected) {
            return this._externalAnchor;
        }
        if (this.element && getActiveWindow().document.contains(this.element)) {
            return this.element;
        }
        return this.pickerOptions.getOverflowAnchor?.() ?? this.element!;
    }

    override show(anchor?: HTMLElement): void {
        this._externalAnchor = anchor;
        super.show();
    }

    override render(container: HTMLElement): void {
        super.render(container);
        container.classList.add('chat-input-picker-item');

        // Apply initial collapsed state now that this.element exists
        const compact = this.pickerOptions.compact.get();
        if (this.element) {
            this.element.classList.toggle('compact', compact);
            this.renderLabel(this.element);
        }
    }

    override setFocusable(_focusable: boolean): void {
        // Chat input pickers are distinct Tab stops, not only roving toolbar items.
        this._updateTabIndex();
    }

    override blur(): void {
        super.blur();
        this._updateTabIndex();
    }

    protected override updateEnabled(): void {
        super.updateEnabled();
        this._updateTabIndex();
    }

    private _updateTabIndex(): void {
        if (this.element) {
            this.element.tabIndex = this.isEnabled() ? 0 : -1;
        }
    }
}
