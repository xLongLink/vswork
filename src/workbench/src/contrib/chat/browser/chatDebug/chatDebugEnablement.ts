/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { Button } from '@vswork/core/browser/ui/button/button.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { defaultButtonStyles } from '@vswork/platform/theme/browser/defaultStyles.js';

import { IPreferencesService } from '../../../../services/preferences/common/preferences.js';
import { AGENT_DEBUG_LOG_FILE_LOGGING_ENABLED_SETTING } from '../../common/promptSyntax/promptTypes.js';

const $ = DOM.$;

export function renderChatDebugLoggingDisabledMessage(
    container: HTMLElement,
    preferencesService: IPreferencesService,
    disposables: DisposableStore
): void {
    const wrapper = DOM.append(container, $('.chat-debug-logging-disabled'));
    DOM.append(
        wrapper,
        $(
            'p.chat-debug-logging-disabled-message',
            undefined,
            localize(
                'chatDebug.loggingDisabled',
                'Agent debug logging is turned off. Enable it to capture and view debug logs for this session.'
            )
        )
    );

    const enableButton = disposables.add(new Button(wrapper, { ...defaultButtonStyles, secondary: true }));
    enableButton.element.style.width = 'auto';
    enableButton.label = localize('chatDebug.openSetting', 'Enable in Settings');
    disposables.add(
        enableButton.onDidClick(() => {
            preferencesService
                .openSettings({ jsonEditor: false, query: AGENT_DEBUG_LOG_FILE_LOGGING_ENABLED_SETTING })
                ?.catch(onUnexpectedError);
        })
    );
}
