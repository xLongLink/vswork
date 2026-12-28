/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ILanguagePackService } from "@vswork/platform/languagePacks/common/languagePacks.js";
import { registerSharedProcessRemoteService } from "@vswork/platform/ipc/electron-browser/services.js";

registerSharedProcessRemoteService(ILanguagePackService, "languagePacks");
