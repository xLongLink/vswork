/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from "@vswork/core/common/errors.js";
import * as nls from "@vswork/core/nls.js";
import { getActiveWindow } from "@vswork/core/browser/dom.js";
import { Categories } from "@vswork/platform/action/common/actionCommonCategories.js";
import { Action2 } from "@vswork/platform/actions/common/actions.js";
import { ServicesAccessor } from "@vswork/platform/instantiation/common/instantiation.js";
import { INativeHostService } from "@vswork/platform/native/common/native.js";

export class OpenWebviewDeveloperToolsAction extends Action2 {
  constructor() {
    super({
      id: "workbench.action.webview.openDeveloperTools",
      title: nls.localize2("openToolsLabel", "Open Webview Developer Tools"),
      category: Categories.Developer,
      metadata: {
        description: nls.localize(
          "openToolsDescription",
          "Opens Developer Tools for active webviews",
        ),
      },
      f1: true,
    });
  }

  run(accessor: ServicesAccessor): Promise<void> {
    const nativeHostService = accessor.get(INativeHostService);

    const iframeWebviewElements = getActiveWindow().document.querySelectorAll(
      "iframe.webview.ready",
    );
    if (iframeWebviewElements.length) {
      console.info(
        nls.localize(
          "iframeWebviewAlert",
          "Using standard dev tools to debug iframe based webview",
        ),
      );
      nativeHostService.openDevTools()?.catch(onUnexpectedError);
    }
    return Promise.resolve();
  }
}
