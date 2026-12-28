/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, Dimension } from "@vswork/core/browser/dom.js";
import { localize } from "@vswork/core/nls.js";
import {
  IContextKeyService,
  RawContextKey,
} from "@vswork/platform/contextkey/common/contextkey.js";
import { IInstantiationService } from "@vswork/platform/instantiation/common/instantiation.js";
import { ServiceCollection } from "@vswork/platform/instantiation/common/serviceCollection.js";
import { IStorageService } from "@vswork/platform/storage/common/storage.js";
import { ITelemetryService } from "@vswork/platform/telemetry/common/telemetry.js";
import { IThemeService } from "@vswork/platform/theme/common/themeService.js";
import { EditorPane } from "@vswork/workbench/browser/parts/editor/editorPane.js";
import { IEditorGroup } from "@vswork/workbench/services/editor/common/editorGroupsService.js";
import { CustomizationsPanelDataSource } from "./customizationsPanelDataSource.js";
import { CustomizationsPanelInput } from "./customizationsPanelInput.js";
import { CustomizationsPanelWidget } from "./customizationsPanelWidget.js";

export const CustomizationsPanelFocusedContext = new RawContextKey<boolean>(
  "customizationsPanelFocused",
  false,
  localize(
    "customizationsPanelFocused",
    "Whether focus is in the MCP Servers panel.",
  ),
);

/** Shows the {@link CustomizationsPanelWidget} for the active session in the Agents window's side pane. */
export class CustomizationsPanelEditor extends EditorPane {
  static readonly ID = CustomizationsPanelInput.EDITOR_ID;

  private widget: CustomizationsPanelWidget | undefined;

  constructor(
    group: IEditorGroup,
    @ITelemetryService telemetryService: ITelemetryService,
    @IThemeService themeService: IThemeService,
    @IStorageService storageService: IStorageService,
    @IContextKeyService private readonly contextKeyService: IContextKeyService,
    @IInstantiationService
    private readonly instantiationService: IInstantiationService,
  ) {
    super(
      CustomizationsPanelEditor.ID,
      group,
      telemetryService,
      themeService,
      storageService,
    );
  }

  protected override createEditor(parent: HTMLElement): void {
    const container = append(parent, $(".customizations-panel-editor"));
    const scopedContextKeyService = this._register(
      this.contextKeyService.createScoped(container),
    );
    CustomizationsPanelFocusedContext.bindTo(scopedContextKeyService).set(true);
    const scopedInstantiationService = this._register(
      this.instantiationService.createChild(
        new ServiceCollection([IContextKeyService, scopedContextKeyService]),
      ),
    );

    const dataSource = this._register(
      scopedInstantiationService.createInstance(CustomizationsPanelDataSource),
    );
    this.widget = this._register(
      scopedInstantiationService.createInstance(
        CustomizationsPanelWidget,
        container,
        dataSource,
      ),
    );
  }

  override focus(): void {
    super.focus();
    this.widget?.focus();
  }

  override layout(dimension: Dimension): void {
    this.widget?.layout(dimension.height, dimension.width);
  }
}
