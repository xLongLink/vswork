/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "@vswork/core/common/path.js";
import { env } from "@vswork/core/common/process.js";
import { URI } from "@vswork/core/common/uri.js";
import {
  getCopilotHomePath,
  ICopilotHomeService,
} from "@vswork/platform/environment/common/copilotHome.js";
import {
  registerSingleton,
  InstantiationType,
} from "@vswork/platform/instantiation/common/extensions.js";
import { IPathService } from "@vswork/platform/path/common/pathService.js";

export { ICopilotHomeService } from "@vswork/platform/environment/common/copilotHome.js";

export class WorkbenchCopilotHomeService implements ICopilotHomeService {
  declare readonly _serviceBrand: undefined;
  readonly home: URI;
  readonly source: ICopilotHomeService["source"];

  constructor(@IPathService pathService: IPathService) {
    this.home = URI.file(
      resolve(
        getCopilotHomePath(
          pathService.userHome({ preferLocal: true }).fsPath,
          env,
        ),
      ),
    );
    this.source = env.COPILOT_HOME ? "environment" : "userHome";
  }
}

registerSingleton(
  ICopilotHomeService,
  WorkbenchCopilotHomeService,
  InstantiationType.Delayed,
);
