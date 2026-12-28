/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from "assert";
import * as dom from "@vswork/core/browser/dom.js";
import { HighlightedLabel } from "@vswork/core/browser/ui/highlightedlabel/highlightedLabel.js";
import { DisposableStore } from "@vswork/core/common/lifecycle.js";
import { ensureNoDisposablesAreLeakedInTestSuite } from "@vswork/core/tests/common/utils.js";
import { TestInstantiationService } from "@vswork/platform/tests/instantiation/common/instantiationServiceMock.js";
import { WatchExpressionsRenderer } from "../../../../src/contrib/debug/browser/watchExpressionsView.js";
import {
  Scope,
  StackFrame,
  Thread,
  Variable,
} from "../../../../src/contrib/debug/common/debugModel.js";
import { MockDebugService, MockSession } from "../common/mockDebug.js";
import { workbenchInstantiationService } from "../../../browser/workbenchTestServices.js";
import { IHoverService } from "@vswork/platform/hover/browser/hover.js";
import { NullHoverService } from "@vswork/platform/tests/hover/browser/nullHoverService.js";
import {
  IDebugService,
  IViewModel,
} from "../../../../src/contrib/debug/common/debug.js";
import { IConfigurationService } from "@vswork/platform/configuration/common/configuration.js";
import { TestConfigurationService } from "@vswork/platform/tests/configuration/common/testConfigurationService.js";
import { DebugExpressionRenderer } from "../../../../src/contrib/debug/browser/debugExpressionRenderer.js";
const $ = dom.$;

function assertWatchVariable(
  disposables: Pick<DisposableStore, "add">,
  watchExpressionsRenderer: WatchExpressionsRenderer,
  displayType: boolean,
) {
  const session = new MockSession();
  const thread = new Thread(session, "mockthread", 1);
  const range = {
    startLineNumber: 1,
    startColumn: 1,
    endLineNumber: undefined!,
    endColumn: undefined!,
  };
  const stackFrame = new StackFrame(
    thread,
    1,
    null!,
    "app.js",
    "normal",
    range,
    0,
    true,
  );
  const scope = new Scope(stackFrame, 1, "local", 1, false, 10, 10);
  const node = {
    element: new Variable(
      session,
      1,
      scope,
      2,
      "foo",
      "bar.foo",
      undefined,
      0,
      0,
      undefined,
      {},
      "string",
    ),
    depth: 0,
    visibleChildrenCount: 1,
    visibleChildIndex: -1,
    collapsible: false,
    collapsed: false,
    visible: true,
    filterData: undefined,
    children: [],
  };
  const expression = $(".");
  const name = $(".");
  const type = $(".");
  const value = $(".");
  const label = disposables.add(new HighlightedLabel(name));
  const lazyButton = $(".");
  const inputBoxContainer = $(".");
  const elementDisposable = disposables.add(new DisposableStore());
  const templateDisposable = disposables.add(new DisposableStore());
  const currentElement = undefined;
  const data = {
    expression,
    name,
    type,
    value,
    label,
    lazyButton,
    inputBoxContainer,
    elementDisposable,
    templateDisposable,
    currentElement,
  };
  watchExpressionsRenderer.renderElement(node, 0, data);
  assert.strictEqual(value.textContent, "");
  assert.strictEqual(
    label.element.textContent,
    displayType ? "foo: " : "foo =",
  );

  node.element.value = "xpto";
  watchExpressionsRenderer.renderElement(node, 0, data);
  assert.strictEqual(value.textContent, "xpto");
  assert.strictEqual(type.textContent, displayType ? "string =" : "");
  assert.strictEqual(
    label.element.textContent,
    displayType ? "foo: " : "foo =",
  );
}

suite("Debug - Watch Debug View", () => {
  const disposables = ensureNoDisposablesAreLeakedInTestSuite();
  let watchExpressionsRenderer: WatchExpressionsRenderer;
  let instantiationService: TestInstantiationService;
  let configurationService: TestConfigurationService;
  let expressionRenderer: DebugExpressionRenderer;

  setup(() => {
    instantiationService = workbenchInstantiationService(
      undefined,
      disposables,
    );
    configurationService = instantiationService.createInstance(
      TestConfigurationService,
    );
    instantiationService.stub(IConfigurationService, configurationService);
    expressionRenderer = instantiationService.createInstance(
      DebugExpressionRenderer,
    );
    const debugService = new MockDebugService();
    instantiationService.stub(IHoverService, NullHoverService);
    debugService.getViewModel = () =>
      <IViewModel>{
        focusedStackFrame: undefined,
        getSelectedExpression: () => undefined,
      };
    debugService.getViewModel().getSelectedExpression = () => undefined;
    instantiationService.stub(IDebugService, debugService);
  });

  test("watch expressions with display type", () => {
    void configurationService.setUserConfiguration("debug", {
      showVariableTypes: true,
    });
    instantiationService.stub(IConfigurationService, configurationService);
    watchExpressionsRenderer = instantiationService.createInstance(
      WatchExpressionsRenderer,
      expressionRenderer,
    );
    assertWatchVariable(disposables, watchExpressionsRenderer, true);
  });

  test("watch expressions", () => {
    void configurationService.setUserConfiguration("debug", {
      showVariableTypes: false,
    });
    instantiationService.stub(IConfigurationService, configurationService);
    watchExpressionsRenderer = instantiationService.createInstance(
      WatchExpressionsRenderer,
      expressionRenderer,
    );
    assertWatchVariable(disposables, watchExpressionsRenderer, false);
  });
});
