/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDefaultChatAgent } from '../../../../../base/common/product.js';
import { upcastPartial } from '../../../../../base/test/common/mock.js';

export const testChatAgent = upcastPartial<IDefaultChatAgent>({
	completionsEnablementSetting: 'github.copilot.enable',
	nextEditSuggestionsSetting: 'github.copilot.nextEditSuggestions.enabled',
	provider: upcastPartial<IDefaultChatAgent['provider']>({ default: { id: 'github', name: 'GitHub' } })
});
