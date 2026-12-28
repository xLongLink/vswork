/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from "@vswork/core/common/event.js";
import { URI } from "@vswork/core/common/uri.js";
import { IURITransformer } from "@vswork/core/common/uriIpc.js";
import { IChannel, IServerChannel } from "@vswork/core/parts/ipc/common/ipc.js";
import { IDownloadService } from "./download.js";

export class DownloadServiceChannel implements IServerChannel {
  constructor(private readonly service: IDownloadService) {}

  listen(_: unknown, _event: string, _arg?: any): Event<any> {
    throw new Error("Invalid listen");
  }

  call(context: any, command: string, args?: any): Promise<any> {
    switch (command) {
      case "download":
        return this.service.download(
          URI.revive(args[0]),
          URI.revive(args[1]),
          args[2] ?? "downloadIpc",
        );
    }
    throw new Error("Invalid call");
  }
}

export class DownloadServiceChannelClient implements IDownloadService {
  declare readonly _serviceBrand: undefined;

  constructor(
    private channel: IChannel,
    private getUriTransformer: () => IURITransformer | null,
  ) {}

  async download(from: URI, to: URI, _callSite?: string): Promise<void> {
    const uriTransformer = this.getUriTransformer();
    if (uriTransformer) {
      from = uriTransformer.transformOutgoingURI(from);
      to = uriTransformer.transformOutgoingURI(to);
    }
    await this.channel.call("download", [from, to]);
  }
}
