/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from "assert";
import { ensureNoDisposablesAreLeakedInTestSuite } from "@vswork/core/tests/common/utils.js";
import {
  buildDelegationTranscript,
  IDelegationTranscriptRequest,
} from "../../../../src/contrib/chat/browser/actions/chatContinueInAction.js";

suite("ChatContinueInAction - delegation transcript", () => {
  ensureNoDisposablesAreLeakedInTestSuite();

  function req(text: string, response?: string): IDelegationTranscriptRequest {
    return {
      message: { text },
      response:
        response !== undefined
          ? { response: { getMarkdown: () => response } }
          : undefined,
    };
  }

  test("buildDelegationTranscript joins user and assistant turns", () => {
    const transcript = buildDelegationTranscript([
      req("hello", "hi there"),
      req("only a question"),
    ]);
    assert.strictEqual(
      transcript,
      "User: hello\nAssistant: hi there\n\nUser: only a question",
    );
  });

  test("buildDelegationTranscript truncates to the most recent content", () => {
    const transcript = buildDelegationTranscript([req("a".repeat(50))], 10);
    assert.strictEqual(transcript.length, 10);
    assert.strictEqual(transcript, "a".repeat(10));
  });
});
