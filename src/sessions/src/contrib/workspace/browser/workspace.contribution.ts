/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  registerWorkbenchContribution2,
  WorkbenchPhase,
} from "@vswork/workbench/common/contributions.js";
import { WorkspaceFolderManagementContribution } from "@vswork/workbench/contrib/sessions/browser/workspaceFolderManagement.js";

registerWorkbenchContribution2(
  WorkspaceFolderManagementContribution.ID,
  WorkspaceFolderManagementContribution,
  WorkbenchPhase.AfterRestored,
);
