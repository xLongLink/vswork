/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerSharedProcessRemoteService } from '@vswork/platform/ipc/electron-browser/services.js';
import { ILanguagePackService } from '@vswork/platform/languagePacks/common/languagePacks.js';

registerSharedProcessRemoteService(ILanguagePackService, 'languagePacks');
