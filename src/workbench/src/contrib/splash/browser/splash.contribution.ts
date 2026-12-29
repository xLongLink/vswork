/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from "@vswork/core/common/async.js";
import {
  WorkbenchPhase,
  registerWorkbenchContribution2,
} from "../../../common/contributions.js";
import { ISplashStorageService } from "./splash.js";
import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import { PartsSplash } from "./partsSplash.js";
import { IPartsSplash } from "@vswork/platform/theme/common/themeService.js";

registerSingleton(
  ISplashStorageService,
  class SplashStorageService implements ISplashStorageService {
    declare readonly _serviceBrand: undefined;

    saveWindowSplash(splash: IPartsSplash): Promise<void> {
      return asPromise(() => {
        const raw = JSON.stringify(splash);
        localStorage.setItem("monaco-parts-splash", raw);
      });
    }
  },
  InstantiationType.Delayed,
);

registerWorkbenchContribution2(
  PartsSplash.ID,
  PartsSplash,
  WorkbenchPhase.BlockStartup,
);
