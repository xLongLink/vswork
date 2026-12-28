/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import "./sessionsCoreServices.registration.js";
import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import { ISessionRepositoryPicker } from "@vswork/workbench/contrib/sessions/browser/sessionRepositoryPicker.js";
import { DefaultSessionRepositoryPicker } from "@vswork/workbench/contrib/sessions/browser/defaultSessionRepositoryPicker.js";
import { ISessionsListPresentation } from "@vswork/workbench/contrib/sessions/browser/sessionsListPresentation.js";
import { DefaultSessionsListPresentation } from "@vswork/workbench/contrib/sessions/browser/defaultSessionsListPresentation.js";

registerSingleton(
  ISessionRepositoryPicker,
  DefaultSessionRepositoryPicker,
  InstantiationType.Delayed,
);
registerSingleton(
  ISessionsListPresentation,
  DefaultSessionsListPresentation,
  InstantiationType.Delayed,
);
