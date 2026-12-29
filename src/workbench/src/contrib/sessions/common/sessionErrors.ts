/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { toErrorMessage } from "@vswork/core/common/errorMessage.js";

export function toNotificationError(error: unknown): Error | string {
  return error instanceof Error || typeof error === "string"
    ? error
    : toErrorMessage(error);
}
