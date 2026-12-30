/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IChecksumService } from '@vswork/platform/checksum/common/checksumService.js';
import { registerSharedProcessRemoteService } from '@vswork/platform/ipc/electron-browser/services.js';

registerSharedProcessRemoteService(IChecksumService, 'checksum');
