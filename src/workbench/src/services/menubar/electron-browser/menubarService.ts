/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IMenubarService } from '@vswork/platform/menubar/electron-browser/menubar.js';
import { registerMainProcessRemoteService } from '@vswork/platform/ipc/electron-browser/services.js';

registerMainProcessRemoteService(IMenubarService, 'menubar');
