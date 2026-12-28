/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from "@vswork/core/common/errors.js";
import { localize, localize2 } from "@vswork/core/nls.js";
import {
  MenuId,
  MenuRegistry,
  Action2,
  registerAction2,
} from "@vswork/platform/actions/common/actions.js";
import { CommandsRegistry } from "@vswork/platform/commands/common/commands.js";
import { IQuickInputService } from "@vswork/platform/quickinput/common/quickInput.js";
import { Registry } from "@vswork/platform/registry/common/platform.js";
import {
  WorkbenchPhase,
  registerWorkbenchContribution2,
} from "../../../common/contributions.js";
import { ExternalUriResolverContribution } from "./externalUriResolver.js";
import { manageTrustedDomainSettingsCommand } from "./trustedDomains.js";
import { TrustedDomainsFileSystemProvider } from "./trustedDomainsFileSystemProvider.js";
import { OpenerValidatorContributions } from "./trustedDomainsValidator.js";
import { ServicesAccessor } from "@vswork/platform/instantiation/common/instantiation.js";
import { Categories } from "@vswork/platform/action/common/actionCommonCategories.js";
import {
  ConfigurationScope,
  Extensions as ConfigurationExtensions,
  IConfigurationRegistry,
} from "@vswork/platform/configuration/common/configurationRegistry.js";
import { workbenchConfigurationNodeBase } from "../../../common/configuration.js";
import {
  ITrustedDomainService,
  TrustedDomainService,
} from "./trustedDomainService.js";
import {
  registerSingleton,
  InstantiationType,
} from "@vswork/platform/instantiation/common/extensions.js";
import {
  IStorageService,
  StorageScope,
  StorageTarget,
} from "@vswork/platform/storage/common/storage.js";
import { IOpenerService } from "@vswork/platform/opener/common/opener.js";

class OpenUrlAction extends Action2 {
  static readonly STORAGE_KEY = "workbench.action.url.openUrl.lastInput";

  constructor() {
    super({
      id: "workbench.action.url.openUrl",
      title: localize2("openUrl", "Open URL"),
      category: Categories.Developer,
      f1: true,
    });
  }

  async run(accessor: ServicesAccessor): Promise<void> {
    const quickInputService = accessor.get(IQuickInputService);
    const openerService = accessor.get(IOpenerService);
    const storageService = accessor.get(IStorageService);

    const value = storageService.get(
      OpenUrlAction.STORAGE_KEY,
      StorageScope.WORKSPACE,
      "",
    );

    return quickInputService
      .input({ prompt: localize("urlToOpen", "URL to open"), value })
      .then((input) => {
        if (input) {
          openerService
            .open(input, { allowContributedOpeners: true })
            ?.catch(onUnexpectedError);
          storageService.store(
            OpenUrlAction.STORAGE_KEY,
            input,
            StorageScope.WORKSPACE,
            StorageTarget.MACHINE,
          );
        }
      });
  }
}

registerAction2(OpenUrlAction);

/**
 * Trusted Domains Contribution
 */

CommandsRegistry.registerCommand(manageTrustedDomainSettingsCommand);
MenuRegistry.appendMenuItem(MenuId.CommandPalette, {
  command: {
    id: manageTrustedDomainSettingsCommand.id,
    title: manageTrustedDomainSettingsCommand.description.description,
  },
});

registerWorkbenchContribution2(
  OpenerValidatorContributions.ID,
  OpenerValidatorContributions,
  WorkbenchPhase.AfterRestored,
);
registerWorkbenchContribution2(
  TrustedDomainsFileSystemProvider.ID,
  TrustedDomainsFileSystemProvider,
  WorkbenchPhase.BlockRestore, // registration only
);
registerWorkbenchContribution2(
  ExternalUriResolverContribution.ID,
  ExternalUriResolverContribution,
  WorkbenchPhase.BlockRestore, // registration only
);

const configurationRegistry = Registry.as<IConfigurationRegistry>(
  ConfigurationExtensions.Configuration,
);
configurationRegistry.registerConfiguration({
  ...workbenchConfigurationNodeBase,
  properties: {
    "workbench.trustedDomains.promptInTrustedWorkspace": {
      scope: ConfigurationScope.APPLICATION,
      type: "boolean",
      default: false,
      description: localize(
        "workbench.trustedDomains.promptInTrustedWorkspace",
        "When enabled, trusted domain prompts will appear when opening links in trusted workspaces.",
      ),
    },
  },
});

registerSingleton(
  ITrustedDomainService,
  TrustedDomainService,
  InstantiationType.Delayed,
);
