/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from "@vswork/core/browser/dom.js";
import { StandardMouseEvent } from "@vswork/core/browser/mouseEvent.js";
import { Action } from "@vswork/core/common/actions.js";
import { KeyChord, KeyCode, KeyMod } from "@vswork/core/common/keyCodes.js";
import {
  DisposableStore,
  MutableDisposable,
} from "@vswork/core/common/lifecycle.js";
import { autorun, IObservable } from "@vswork/core/common/observable.js";
import { createConfigureKeybindingAction } from "@vswork/platform/actions/common/menuService.js";
import { ICommandService } from "@vswork/platform/commands/common/commands.js";
import {
  ContextKeyExpr,
  ContextKeyExpression,
} from "@vswork/platform/contextkey/common/contextkey.js";
import { IContextMenuService } from "@vswork/platform/contextview/browser/contextView.js";
import { IKeybindingService } from "@vswork/platform/keybinding/common/keybinding.js";
import { ChatContextKeys } from "../../../chat/common/actions/chatContextKeys.js";
import { IsSessionsWindowContext } from "../../../../common/contextkeys.js";
import {
  IsNewChatSessionContext,
  NewSessionComposerFocusContext,
  SessionEnvironmentPickerVisibleContext,
  SessionHarnessPickerVisibleContext,
  SessionWorkspacePickerVisibleContext,
  SessionBranchPickerVisibleContext,
  SessionWorktreePickerVisibleContext,
  SessionSyncActionVisibleContext,
} from "../../common/contextkeys.js";

export const FOCUS_NEW_SESSION_WORKSPACE_PICKER_KEYBINDING = KeyChord(
  KeyMod.CtrlCmd | KeyCode.KeyK,
  KeyMod.CtrlCmd | KeyCode.KeyF,
);
export const FOCUS_NEW_SESSION_ENVIRONMENT_PICKER_KEYBINDING = KeyChord(
  KeyMod.CtrlCmd | KeyCode.KeyK,
  KeyMod.CtrlCmd | KeyCode.KeyE,
);
export const FOCUS_NEW_SESSION_HARNESS_PICKER_KEYBINDING = KeyChord(
  KeyMod.CtrlCmd | KeyCode.KeyK,
  KeyMod.CtrlCmd | KeyCode.KeyH,
);
export const FOCUS_NEW_SESSION_BRANCH_PICKER_KEYBINDING = KeyChord(
  KeyMod.CtrlCmd | KeyCode.KeyK,
  KeyMod.CtrlCmd | KeyCode.KeyB,
);
export const FOCUS_NEW_SESSION_WORKTREE_PICKER_KEYBINDING = KeyChord(
  KeyMod.CtrlCmd | KeyCode.KeyK,
  KeyMod.CtrlCmd | KeyCode.KeyT,
);
export const FOCUS_SESSION_SYNC_ACTION_KEYBINDING = KeyChord(
  KeyMod.CtrlCmd | KeyCode.KeyK,
  KeyMod.CtrlCmd | KeyCode.KeyY,
);

export const FOCUS_NEW_SESSION_WORKSPACE_PICKER_WHEN = ContextKeyExpr.and(
  IsSessionsWindowContext,
  IsNewChatSessionContext,
  ChatContextKeys.enabled,
  ContextKeyExpr.or(
    ChatContextKeys.inputHasFocus,
    NewSessionComposerFocusContext,
  ),
  SessionWorkspacePickerVisibleContext,
)!;

export const FOCUS_NEW_SESSION_ENVIRONMENT_PICKER_WHEN = ContextKeyExpr.and(
  IsSessionsWindowContext,
  IsNewChatSessionContext,
  ChatContextKeys.enabled,
  ContextKeyExpr.or(
    ChatContextKeys.inputHasFocus,
    NewSessionComposerFocusContext,
  ),
  SessionEnvironmentPickerVisibleContext,
)!;

export const FOCUS_NEW_SESSION_HARNESS_PICKER_WHEN = ContextKeyExpr.and(
  IsSessionsWindowContext,
  IsNewChatSessionContext,
  ChatContextKeys.enabled,
  ContextKeyExpr.or(
    ChatContextKeys.inputHasFocus,
    NewSessionComposerFocusContext,
  ),
  SessionHarnessPickerVisibleContext,
)!;

export const FOCUS_NEW_SESSION_BRANCH_PICKER_WHEN = ContextKeyExpr.and(
  IsSessionsWindowContext,
  IsNewChatSessionContext,
  ChatContextKeys.enabled,
  ContextKeyExpr.or(
    ChatContextKeys.inputHasFocus,
    NewSessionComposerFocusContext,
  ),
  SessionBranchPickerVisibleContext,
)!;

export const FOCUS_NEW_SESSION_WORKTREE_PICKER_WHEN = ContextKeyExpr.and(
  IsSessionsWindowContext,
  IsNewChatSessionContext,
  ChatContextKeys.enabled,
  ContextKeyExpr.or(
    ChatContextKeys.inputHasFocus,
    NewSessionComposerFocusContext,
  ),
  SessionWorktreePickerVisibleContext,
)!;

export const FOCUS_SESSION_SYNC_ACTION_WHEN = ContextKeyExpr.and(
  IsSessionsWindowContext,
  IsNewChatSessionContext,
  ChatContextKeys.enabled,
  ContextKeyExpr.or(
    ChatContextKeys.inputHasFocus,
    NewSessionComposerFocusContext,
  ),
  SessionSyncActionVisibleContext,
)!;

export function registerPickerKeybindingPresentation(
  store: DisposableStore,
  element: HTMLElement,
  label: string,
  commandId: string,
  when: ContextKeyExpression,
  enabled: IObservable<boolean>,
  commandService: ICommandService,
  contextMenuService: IContextMenuService,
  action: Action,
  keybindingService: IKeybindingService,
): void {
  const presentation = store.add(new MutableDisposable<DisposableStore>());
  store.add(
    autorun((reader) => {
      const presentationStore = new DisposableStore();
      const isEnabled = enabled.read(reader);
      const updateHover = () => {
        action.tooltip = isEnabled
          ? keybindingService.appendKeybinding(label, commandId)
          : label;
      };
      updateHover();
      presentationStore.add(
        keybindingService.onDidUpdateKeybindings(updateHover),
      );
      if (isEnabled) {
        presentationStore.add(
          dom.addDisposableListener(
            element,
            dom.EventType.CONTEXT_MENU,
            (event) => {
              dom.EventHelper.stop(event, true);
              const anchor = new StandardMouseEvent(
                dom.getWindow(element),
                event,
              );
              contextMenuService.showContextMenu({
                getAnchor: () => anchor,
                getActions: () => [
                  createConfigureKeybindingAction(
                    commandService,
                    keybindingService,
                    commandId,
                    when,
                  ),
                ],
              });
            },
          ),
        );
      }
      presentation.value = presentationStore;
    }),
  );
}
