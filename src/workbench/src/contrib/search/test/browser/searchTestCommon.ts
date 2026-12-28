/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from "@vswork/core/common/lifecycle.js";
import { isWindows } from "@vswork/core/common/platform.js";
import { URI } from "@vswork/core/common/uri.js";
import { IModelService } from "@vswork/editor/common/services/model.js";
import { ModelService } from "@vswork/editor/common/services/modelService.js";
import { IConfigurationService } from "@vswork/platform/configuration/common/configuration.js";
import { TestConfigurationService } from "@vswork/platform/configuration/test/common/testConfigurationService.js";
import { IContextKeyService } from "@vswork/platform/contextkey/common/contextkey.js";
import { TestInstantiationService } from "@vswork/platform/instantiation/test/common/instantiationServiceMock.js";
import { MockContextKeyService } from "@vswork/platform/keybinding/test/common/mockKeybindingService.js";
import { IThemeService } from "@vswork/platform/theme/common/themeService.js";
import { TestThemeService } from "@vswork/platform/theme/test/common/testThemeService.js";
import { INotebookEditorService } from "../../../notebook/browser/services/notebookEditorService.js";
import { NotebookEditorWidgetService } from "../../../notebook/browser/services/notebookEditorServiceImpl.js";
import { IEditorGroupsService } from "../../../../services/editor/common/editorGroupsService.js";
import { IEditorService } from "../../../../services/editor/common/editorService.js";
import { IFileMatch } from "../../../../services/search/common/search.js";
import {
  TestEditorGroupsService,
  TestEditorService,
} from "../../../../test/browser/workbenchTestServices.js";
import { ISearchResult } from "../../browser/searchTreeModel/searchTreeCommon.js";

export function createFileUriFromPathFromRoot(path?: string): URI {
  const rootName = getRootName();
  if (path) {
    return URI.file(`${rootName}${path}`);
  } else {
    if (isWindows) {
      return URI.file(`${rootName}/`);
    } else {
      return URI.file(rootName);
    }
  }
}

export function getRootName(): string {
  if (isWindows) {
    return "c:";
  } else {
    return "";
  }
}

export function stubModelService(
  instantiationService: TestInstantiationService,
  addDisposable: (e: IDisposable) => void,
): IModelService {
  instantiationService.stub(IThemeService, new TestThemeService());
  const config = new TestConfigurationService();
  config.setUserConfiguration("search", { searchOnType: true });
  instantiationService.stub(IConfigurationService, config);
  const modelService = instantiationService.createInstance(ModelService);
  addDisposable(modelService);
  return modelService;
}

export function stubNotebookEditorService(
  instantiationService: TestInstantiationService,
  addDisposable: (e: IDisposable) => void,
): INotebookEditorService {
  instantiationService.stub(
    IEditorGroupsService,
    new TestEditorGroupsService(),
  );
  instantiationService.stub(IContextKeyService, new MockContextKeyService());
  const es = new TestEditorService();
  addDisposable(es);
  instantiationService.stub(IEditorService, es);
  const notebookEditorWidgetService = instantiationService.createInstance(
    NotebookEditorWidgetService,
  );
  addDisposable(notebookEditorWidgetService);
  return notebookEditorWidgetService;
}

export function addToSearchResult(
  searchResult: ISearchResult,
  allRaw: IFileMatch[],
  searchInstanceID = "",
) {
  searchResult.add(allRaw, searchInstanceID, false);
}
