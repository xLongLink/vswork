/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from "@vswork/core/common/lifecycle.js";
import {
  IWorkbenchContribution,
  registerWorkbenchContribution2,
  WorkbenchPhase,
} from "../../../common/contributions.js";
import { IAiToolUsageService } from "../common/aiToolUsage.js";
import { LaunchEnvironmentCollector } from "./aiToolUsageCollectors.js";

class AiToolUsageDesktopCollectorsContribution
  extends Disposable
  implements IWorkbenchContribution
{
  static readonly ID = "workbench.contrib.aiToolUsageDesktopCollectors";

  constructor(@IAiToolUsageService aiToolUsageService: IAiToolUsageService) {
    super();
    this._register(
      aiToolUsageService.registerSnapshotCollector(
        new LaunchEnvironmentCollector(),
      ),
    );
  }
}

registerWorkbenchContribution2(
  AiToolUsageDesktopCollectorsContribution.ID,
  AiToolUsageDesktopCollectorsContribution,
  WorkbenchPhase.Eventually,
);
