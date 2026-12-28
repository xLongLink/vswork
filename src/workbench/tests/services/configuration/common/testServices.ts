/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from "@vswork/core/common/uri.js";
import {
  IJSONEditingService,
  IJSONValue,
} from "../../../../src/services/configuration/common/jsonEditing.js";

export class TestJSONEditingService implements IJSONEditingService {
  _serviceBrand: undefined;

  async write(
    resource: URI,
    values: IJSONValue[],
    save: boolean,
  ): Promise<void> {}
}
