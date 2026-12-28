/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import { ITitleService } from "@vswork/workbench/services/title/browser/titleService.js";
import { TitleService } from "../../../browser/parts/titlebarPart.js";

registerSingleton(ITitleService, TitleService, InstantiationType.Eager);
