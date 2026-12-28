/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import { ISharedProcessService } from "@vswork/platform/ipc/electron-browser/services.js";
import { IChannel } from "@vswork/core/parts/ipc/common/ipc.js";
import {
  IExtensionTipsService,
  IExecutableBasedExtensionTip,
  IConfigBasedExtensionTip,
} from "@vswork/platform/extensionManagement/common/extensionManagement.js";
import { URI } from "@vswork/core/common/uri.js";
import { ExtensionTipsService } from "@vswork/platform/extensionManagement/common/extensionTipsService.js";
import { IFileService } from "@vswork/platform/files/common/files.js";
import { IProductService } from "@vswork/platform/product/common/productService.js";
import { Schemas } from "@vswork/core/common/network.js";

class NativeExtensionTipsService
  extends ExtensionTipsService
  implements IExtensionTipsService
{
  private readonly channel: IChannel;

  constructor(
    @IFileService fileService: IFileService,
    @IProductService productService: IProductService,
    @ISharedProcessService sharedProcessService: ISharedProcessService,
  ) {
    super(fileService, productService);
    this.channel = sharedProcessService.getChannel("extensionTipsService");
  }

  override getConfigBasedTips(
    folder: URI,
  ): Promise<IConfigBasedExtensionTip[]> {
    if (folder.scheme === Schemas.file) {
      return this.channel.call<IConfigBasedExtensionTip[]>(
        "getConfigBasedTips",
        [folder],
      );
    }
    return super.getConfigBasedTips(folder);
  }

  override getImportantExecutableBasedTips(): Promise<
    IExecutableBasedExtensionTip[]
  > {
    return this.channel.call<IExecutableBasedExtensionTip[]>(
      "getImportantExecutableBasedTips",
    );
  }

  override getOtherExecutableBasedTips(): Promise<
    IExecutableBasedExtensionTip[]
  > {
    return this.channel.call<IExecutableBasedExtensionTip[]>(
      "getOtherExecutableBasedTips",
    );
  }
}

registerSingleton(
  IExtensionTipsService,
  NativeExtensionTipsService,
  InstantiationType.Delayed,
);
