/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, IDisposable } from "@vswork/core/common/lifecycle.js";
import {
  AgentHostFileSystemProvider,
  type IRemoteFilesystemConnection,
} from "@vswork/agents/common/agentHostFileSystemProvider.js";
import {
  SYNCED_CUSTOMIZATION_DISPLAY_NAME,
  SYNCED_CUSTOMIZATION_SCHEME,
} from "@vswork/agents/common/agentHostCustomizationUri.js";
import {
  AGENT_HOST_LABEL_FORMATTER,
  AGENT_HOST_SCHEME,
} from "@vswork/platform/agentHost/common/agentHostUri.js";
import { IFileService } from "@vswork/platform/files/common/files.js";
import { InMemoryFileSystemProvider } from "@vswork/platform/files/common/inMemoryFilesystemProvider.js";
import { IBrowserResourceService } from "@vswork/platform/files/common/browserResourceService.js";
import {
  createDecorator,
  IInstantiationService,
} from "@vswork/platform/instantiation/common/instantiation.js";
import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import { ILabelService } from "@vswork/platform/label/common/label.js";
import {
  ISearchService,
  SearchProviderType,
} from "../../search/common/search.js";
import { FileSystemFileSearchProvider } from "../../search/common/fileSystemFileSearchProvider.js";

export { SYNCED_CUSTOMIZATION_DISPLAY_NAME, SYNCED_CUSTOMIZATION_SCHEME };

export const IAgentHostFileSystemService =
  createDecorator<IAgentHostFileSystemService>("agentHostFileSystemService");

export interface IAgentHostFileSystemService {
  readonly _serviceBrand: undefined;

  /**
   * Register a mapping from a URI authority to a connection so that
   * `vscode-agent-host://[authority]/…` URIs resolve through this connection.
   */
  registerAuthority(
    authority: string,
    connection: IRemoteFilesystemConnection,
  ): IDisposable;

  /**
   * Ensures the in-memory filesystem provider for synced customizations
   * (`vscode-synced-customization:` scheme) is registered. Called lazily
   * by {@link SyncedCustomizationBundler} — safe to call multiple times.
   */
  ensureSyncedCustomizationProvider(): void;
}

class AgentHostFileSystemService
  extends Disposable
  implements IAgentHostFileSystemService
{
  declare readonly _serviceBrand: undefined;

  private readonly _fsProvider: AgentHostFileSystemProvider;
  private _syncedCustomizationProviderRegistered = false;

  constructor(
    @IFileService private readonly _fileService: IFileService,
    @ILabelService labelService: ILabelService,
    @ISearchService searchService: ISearchService,
    @IInstantiationService instantiationService: IInstantiationService,
    @IBrowserResourceService browserResourceService: IBrowserResourceService,
  ) {
    super();

    this._fsProvider = this._register(new AgentHostFileSystemProvider());
    this._register(
      _fileService.registerProvider(AGENT_HOST_SCHEME, this._fsProvider),
    );
    this._register(browserResourceService.registerScheme(AGENT_HOST_SCHEME));
    const searchProvider = this._register(
      instantiationService.createInstance(FileSystemFileSearchProvider),
    );
    this._register(
      searchService.registerSearchResultProvider(
        AGENT_HOST_SCHEME,
        SearchProviderType.file,
        searchProvider,
      ),
    );

    this._register(labelService.registerFormatter(AGENT_HOST_LABEL_FORMATTER));
  }

  registerAuthority(
    authority: string,
    connection: IRemoteFilesystemConnection,
  ): IDisposable {
    return this._fsProvider.registerAuthority(authority, connection);
  }

  ensureSyncedCustomizationProvider(): void {
    if (!this._syncedCustomizationProviderRegistered) {
      this._syncedCustomizationProviderRegistered = true;
      const provider = this._register(new InMemoryFileSystemProvider());
      this._register(
        this._fileService.registerProvider(
          SYNCED_CUSTOMIZATION_SCHEME,
          provider,
        ),
      );
    }
  }
}

registerSingleton(
  IAgentHostFileSystemService,
  AgentHostFileSystemService,
  InstantiationType.Delayed,
);
