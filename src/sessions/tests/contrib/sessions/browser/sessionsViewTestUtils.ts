/* SPDX-License-Identifier: MIT */

import assert from "assert";
import { isArrayOf } from "@vswork/core/common/types.js";
import { SessionsGrouping } from "@vswork/workbench/contrib/sessions/browser/views/sessionsListCommon.js";
import { SessionsView } from "@vswork/workbench/contrib/sessions/browser/views/sessionsView.js";

function isGrouping(value: unknown): value is SessionsGrouping {
  return Object.values(SessionsGrouping).some((grouping) => grouping === value);
}

export function offeredGroupings(host: object): readonly SessionsGrouping[] {
  const value: unknown = Reflect.get(
    SessionsView.prototype,
    "offeredGroupings",
    host,
  );
  assert.ok(isArrayOf(value, isGrouping));
  return value;
}

export function readGrouping(
  host: object,
  key: "nonInboxGrouping" | "storedNonInboxGrouping",
): SessionsGrouping {
  const value: unknown = Reflect.get(SessionsView.prototype, key, host);
  assert.ok(isGrouping(value));
  return value;
}

export function readInboxFlag(
  host: object,
  key: "inboxAvailable" | "canEnterInbox",
): boolean {
  const value: unknown = Reflect.get(SessionsView.prototype, key, host);
  assert.ok(typeof value === "boolean");
  return value;
}
