/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from "@vswork/core/common/async.js";
import assert from "assert";
import { upcastPartial } from "@vswork/core/tests/common/mock.js";
import { ensureNoDisposablesAreLeakedInTestSuite } from "@vswork/core/tests/common/utils.js";
import {
  IConfirmation,
  IDialogService,
} from "@vswork/platform/dialogs/common/dialogs.js";
import { ShutdownReason } from "../../../../src/services/lifecycle/common/lifecycle.js";
import { AgentSessionProviders } from "../../../../src/contrib/chat/browser/agentSessions/agentSessions.js";
import { AgentSessionStatus } from "../../../../src/contrib/chat/browser/agentSessions/agentSessionsModel.js";
import {
  confirmSessionShutdown,
  getChatUnattendedRestartBlocker,
  getEffectiveSessionShutdownReason,
  shouldWarnForSessionShutdown,
} from "../../../../src/contrib/chat/electron-browser/chatLifecycle.js";

suite("ChatLifecycle", () => {
  type TestSession = Parameters<typeof shouldWarnForSessionShutdown>[0];

  function createSession(
    providerType: string,
    status = AgentSessionStatus.InProgress,
    archived = false,
  ): TestSession {
    return {
      providerType,
      status,
      isArchived: () => archived,
    };
  }

  test("warns only for active non-cloud sessions that are not archived", () => {
    assert.strictEqual(
      shouldWarnForSessionShutdown(createSession(AgentSessionProviders.Local)),
      true,
    );
    assert.strictEqual(
      shouldWarnForSessionShutdown(
        createSession(
          AgentSessionProviders.Background,
          AgentSessionStatus.NeedsInput,
        ),
      ),
      true,
    );
    assert.strictEqual(
      shouldWarnForSessionShutdown(createSession(AgentSessionProviders.Cloud)),
      false,
    );
    assert.strictEqual(
      shouldWarnForSessionShutdown(
        createSession(
          AgentSessionProviders.Local,
          AgentSessionStatus.InProgress,
          true,
        ),
      ),
      false,
    );
    assert.strictEqual(
      shouldWarnForSessionShutdown(
        createSession(
          AgentSessionProviders.Local,
          AgentSessionStatus.Completed,
        ),
      ),
      false,
    );
  });

  test("treats closing the last non-macOS window as application quit", () => {
    const scenarios = [
      {
        name: "last Windows/Linux window",
        reason: ShutdownReason.CLOSE,
        windowCount: 1,
        macintosh: false,
      },
      {
        name: "another Windows/Linux window remains",
        reason: ShutdownReason.CLOSE,
        windowCount: 2,
        macintosh: false,
      },
      {
        name: "last macOS window",
        reason: ShutdownReason.CLOSE,
        windowCount: 1,
        macintosh: true,
      },
      {
        name: "explicit quit",
        reason: ShutdownReason.QUIT,
        windowCount: 2,
        macintosh: false,
      },
    ];

    assert.deepStrictEqual(
      scenarios.map((scenario) => {
        const effectiveReason = getEffectiveSessionShutdownReason(
          scenario.reason,
          scenario.windowCount,
          scenario.macintosh,
        );
        return {
          name: scenario.name,
          effectiveReason,
        };
      }),
      [
        {
          name: "last Windows/Linux window",
          effectiveReason: ShutdownReason.QUIT,
        },
        {
          name: "another Windows/Linux window remains",
          effectiveReason: ShutdownReason.CLOSE,
        },
        { name: "last macOS window", effectiveReason: ShutdownReason.CLOSE },
        { name: "explicit quit", effectiveReason: ShutdownReason.QUIT },
      ],
    );
  });

  test("getChatUnattendedRestartBlocker", () => {
    assert.deepStrictEqual(
      {
        idle: getChatUnattendedRestartBlocker(
          false,
          [],
          [
            createSession(
              AgentSessionProviders.Local,
              AgentSessionStatus.Completed,
            ),
          ],
        ),
        requestInProgress: getChatUnattendedRestartBlocker(true, [], []),
        requestMaterializing: getChatUnattendedRestartBlocker(
          false,
          [AgentSessionProviders.Local],
          [],
        ),
        cloudSessionInProgress: getChatUnattendedRestartBlocker(
          false,
          [],
          [createSession(AgentSessionProviders.Cloud)],
        ),
        archivedSessionInProgress: getChatUnattendedRestartBlocker(
          false,
          [],
          [
            createSession(
              AgentSessionProviders.Local,
              AgentSessionStatus.InProgress,
              true,
            ),
          ],
        ),
        remoteSessionNeedsInput: getChatUnattendedRestartBlocker(
          false,
          [],
          [
            createSession(
              "remote-host-copilotcli",
              AgentSessionStatus.NeedsInput,
            ),
          ],
        ),
      },
      {
        idle: undefined,
        requestInProgress: "chat.requestInProgress",
        requestMaterializing: "chat.requestInProgress",
        cloudSessionInProgress: undefined,
        archivedSessionInProgress: "chat.sessionInProgress",
        remoteSessionNeedsInput: "chat.sessionInProgress",
      },
    );
  });

  test("uses a custom shutdown confirmation attached to the closing window", async () => {
    let confirmation: IConfirmation | undefined;
    const confirmed = await confirmSessionShutdown(
      upcastPartial<IDialogService>({
        confirm: (options) =>
          asPromise(() => {
            confirmation = options;
            return { confirmed: true };
          }),
      }),
      ShutdownReason.QUIT,
    );

    assert.deepStrictEqual(
      {
        confirmed,
        custom: confirmation?.custom,
      },
      {
        confirmed: true,
        custom: true,
      },
    );
  });

  ensureNoDisposablesAreLeakedInTestSuite();
});
