/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from "assert";
import { ensureNoDisposablesAreLeakedInTestSuite } from "@vswork/core/tests/common/utils.js";
import {
  AutomationDialogTelemetry,
  logAutomationViewShown,
  withAutomationDialogPersistenceTelemetry,
} from "../../../../src/contrib/automations/browser/automationTelemetry.js";
import { TestDataTelemetryService } from "@vswork/platform/tests/telemetry/common/testTelemetryService.js";

suite("Automation telemetry", () => {
  ensureNoDisposablesAreLeakedInTestSuite();

  test("reports identifier-free view and dialog funnel outcomes once", async () => {
    const telemetryService = new TestDataTelemetryService();
    logAutomationViewShown(telemetryService);
    const dialog = new AutomationDialogTelemetry(telemetryService, "create");
    dialog.validationFailed();
    dialog.validationFailed();
    dialog.captureFailed();
    dialog.captureFailed();
    dialog.complete(false);
    dialog.complete(true);
    await assert.rejects(
      withAutomationDialogPersistenceTelemetry(
        telemetryService,
        "update",
        () => {
          return Promise.reject(new Error("storage unavailable"));
        },
      ),
      /storage unavailable/,
    );

    assert.deepStrictEqual(telemetryService.events, [
      { name: "automation.viewShown", data: { surface: "agentsWindow" } },
      { name: "automation.newInitiated", data: { surface: "agentsWindow" } },
      {
        name: "automation.dialogOutcome",
        data: { operation: "create", outcome: "validationFailed" },
      },
      {
        name: "automation.dialogOutcome",
        data: { operation: "create", outcome: "captureFailed" },
      },
      {
        name: "automation.dialogOutcome",
        data: { operation: "create", outcome: "cancelled" },
      },
      {
        name: "automation.dialogOutcome",
        data: { operation: "update", outcome: "persistenceFailed" },
      },
    ]);
  });
});
