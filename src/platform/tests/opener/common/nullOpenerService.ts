/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from "@vswork/core/common/lifecycle.js";
import { URI } from "@vswork/core/common/uri.js";
import { IOpenerService } from "../../../src/opener/common/opener.js";

export const NullOpenerService = Object.freeze<IOpenerService>({
  _serviceBrand: undefined,
  registerOpener() {
    return Disposable.None;
  },
  registerValidator() {
    return Disposable.None;
  },
  registerExternalUriResolver() {
    return Disposable.None;
  },
  setDefaultExternalOpener() {},
  registerExternalOpener() {
    return Disposable.None;
  },
  open() {
    return Promise.resolve(false);
  },
  async resolveExternalUri(uri: URI) {
    return { resolved: uri, dispose() {} };
  },
});
