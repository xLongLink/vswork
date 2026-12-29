/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';

import { IChatWidget, IChatWidgetRevealer, IChatWidgetService } from '../../../../../src/contrib/chat/browser/chat.js';
import { ChatAgentLocation } from '../../../../../src/contrib/chat/common/constants.js';

export class MockChatWidgetService implements IChatWidgetService {
    readonly onDidAddWidget: Event<IChatWidget> = Event.None;
    readonly onDidRemoveWidget: Event<IChatWidget> = Event.None;
    readonly onDidChangeWidgetVisibility: Event<IChatWidget> = Event.None;
    readonly onDidBackgroundSession: Event<URI> = Event.None;
    readonly onDidChangeFocusedWidget: Event<IChatWidget | undefined> = Event.None;
    readonly onDidChangeFocusedSession: Event<void> = Event.None;

    readonly _serviceBrand: undefined;

    /**
     * Returns the most recently focused widget if any.
     */
    readonly lastFocusedWidget: IChatWidget | undefined;

    getWidgetByInputUri(_uri: URI): IChatWidget | undefined {
        return undefined;
    }

    getWidgetBySessionResource(_sessionResource: URI): IChatWidget | undefined {
        return undefined;
    }

    getWidgetsByLocations(_location: ChatAgentLocation): ReadonlyArray<IChatWidget> {
        return [];
    }

    revealWidget(_preserveFocus?: boolean): Promise<IChatWidget | undefined> {
        return Promise.resolve(undefined);
    }

    registerWidgetRevealer(_revealer: IChatWidgetRevealer): IDisposable {
        return Disposable.None;
    }

    revealChatView(_preserveFocus?: boolean): Promise<IChatWidget | undefined> {
        return Promise.resolve(undefined);
    }

    reveal(_widget: IChatWidget, _preserveFocus?: boolean): Promise<boolean> {
        return Promise.resolve(true);
    }

    revealRequest(): void {}

    getAllWidgets(): ReadonlyArray<IChatWidget> {
        return [];
    }

    openSession(_sessionResource: URI): Promise<IChatWidget | undefined> {
        throw new Error('Method not implemented.');
    }

    register(_newWidget: IChatWidget): IDisposable {
        return Disposable.None;
    }
}

/**
 * Creates a chat widget whose input part refers back to the widget, like `ChatWidget` and `ChatInputPart`,
 * so the widget cannot be serialized as JSON.
 */
export function createCircularChatWidget(inputUri: URI, sessionResource: URI | undefined): IChatWidget {
    const input = { inputUri, widget: undefined as IChatWidget | undefined };
    const widget = upcastPartial<IChatWidget>({
        input: upcastPartial<IChatWidget['input']>(input),
        viewModel: sessionResource
            ? upcastPartial<NonNullable<IChatWidget['viewModel']>>({ sessionResource })
            : undefined
    });
    input.widget = widget;
    return widget;
}
