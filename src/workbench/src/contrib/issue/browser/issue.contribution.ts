/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from "@vswork/core/nls.js";
import { CommandsRegistry } from "@vswork/platform/commands/common/commands.js";
import { IConfigurationService } from "@vswork/platform/configuration/common/configuration.js";
import {
  Extensions as ConfigurationExtensions,
  IConfigurationRegistry,
} from "@vswork/platform/configuration/common/configurationRegistry.js";
import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import { IProductService } from "@vswork/platform/product/common/productService.js";
import { Registry } from "@vswork/platform/registry/common/platform.js";
import {
  registerWorkbenchContribution2,
  WorkbenchPhase,
} from "../../../common/contributions.js";
import { IssueFormService } from "./issueFormService.js";
import { BrowserIssueService } from "./issueService.js";
import "./issueTroubleshoot.js";
import { IIssueFormService, IWorkbenchIssueService } from "../common/issue.js";
import { BaseIssueContribution } from "../common/issue.contribution.js";
import {
  BrowserRecordingService,
  IRecordingService,
} from "./recordingService.js";
import {
  BrowserGitHubUploadService,
  IGitHubUploadService,
} from "./githubUploadService.js";

class WebIssueContribution extends BaseIssueContribution {
  static readonly ID = "workbench.contrib.webIssue";

  constructor(
    @IProductService productService: IProductService,
    @IConfigurationService configurationService: IConfigurationService,
  ) {
    super(productService, configurationService);
    Registry.as<IConfigurationRegistry>(
      ConfigurationExtensions.Configuration,
    ).registerConfiguration({
      properties: {
        "issueReporter.experimental.webReporter": {
          type: "boolean",
          default: productService.quality !== "stable",
          description: "Enable experimental issue reporter for web.",
        },
      },
    });
  }
}

registerWorkbenchContribution2(
  WebIssueContribution.ID,
  WebIssueContribution,
  WorkbenchPhase.AfterRestored,
);

registerSingleton(
  IWorkbenchIssueService,
  BrowserIssueService,
  InstantiationType.Delayed,
);
registerSingleton(
  IIssueFormService,
  IssueFormService,
  InstantiationType.Delayed,
);
registerSingleton(
  IRecordingService,
  BrowserRecordingService,
  InstantiationType.Delayed,
);
registerSingleton(
  IGitHubUploadService,
  BrowserGitHubUploadService,
  InstantiationType.Delayed,
);

CommandsRegistry.registerCommand("_issues.getSystemStatus", (_accessor) => {
  return nls.localize(
    "statusUnsupported",
    "The --status argument is not yet supported in browsers.",
  );
});
