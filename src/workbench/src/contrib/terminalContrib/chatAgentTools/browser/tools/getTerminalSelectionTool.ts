/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from "@vswork/core/common/async.js";
import type { CancellationToken } from "@vswork/core/common/cancellation.js";
import { Codicon } from "@vswork/core/common/codicons.js";
import { Disposable } from "@vswork/core/common/lifecycle.js";
import { localize } from "@vswork/core/nls.js";
import {
  ToolDataSource,
  type IPreparedToolInvocation,
  type IToolData,
  type IToolImpl,
  type IToolInvocation,
  type IToolInvocationPreparationContext,
  type IToolResult,
  type CountTokensCallback,
  type ToolProgress,
} from "../../../../chat/common/tools/languageModelToolsService.js";
import { ITerminalService } from "../../../../terminal/browser/terminal.js";
import { TerminalToolId } from "./toolIds.js";

export const GetTerminalSelectionToolData: IToolData = {
  id: TerminalToolId.TerminalSelection,
  toolReferenceName: "terminalSelection",
  legacyToolReferenceFullNames: ["runCommands/terminalSelection"],
  displayName: localize(
    "terminalSelectionTool.displayName",
    "Get Terminal Selection",
  ),
  modelDescription: "Get the current selection in the active terminal.",
  source: ToolDataSource.Internal,
  icon: Codicon.terminal,
};

export class GetTerminalSelectionTool extends Disposable implements IToolImpl {
  constructor(
    @ITerminalService private readonly _terminalService: ITerminalService,
  ) {
    super();
  }

  prepareToolInvocation(
    _context: IToolInvocationPreparationContext,
    _token: CancellationToken,
  ): Promise<IPreparedToolInvocation | undefined> {
    return Promise.resolve({
      invocationMessage: localize(
        "getTerminalSelection.progressive",
        "Reading terminal selection",
      ),
      pastTenseMessage: localize(
        "getTerminalSelection.past",
        "Read terminal selection",
      ),
    });
  }

  invoke(
    _invocation: IToolInvocation,
    _countTokens: CountTokensCallback,
    _progress: ToolProgress,
    _token: CancellationToken,
  ): Promise<IToolResult> {
    return asPromise(() => {
      const activeInstance = this._terminalService.activeInstance;
      if (!activeInstance) {
        return {
          content: [
            {
              kind: "text",
              value: "No active terminal instance found.",
            },
          ],
        };
      }

      const selection = activeInstance.selection;
      if (!selection) {
        return {
          content: [
            {
              kind: "text",
              value: "No text is currently selected in the active terminal.",
            },
          ],
        };
      }

      return {
        content: [
          {
            kind: "text",
            value: `The active terminal's selection:\n${selection}`,
          },
        ],
      };
    });
  }
}
