/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '@vswork/core/common/network.js';
import { isMacintosh, isWindows } from '@vswork/core/common/platform.js';
import { localize2 } from '@vswork/core/nls.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';

import { ResourceContextKey } from '../../../common/contextkeys.js';
import { IWorkingCopyHistoryService } from '../../../services/workingCopy/common/workingCopyHistory.js';
import { LOCAL_HISTORY_SINGLE_ITEM_MENU_CONTEXT_KEY } from '../browser/localHistory.js';
import { findLocalHistoryEntry, ITimelineCommandArgument } from '../browser/localHistoryCommands.js';

//#region Delete

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.localHistory.revealInOS',
                title: isWindows
                    ? localize2('revealInWindows', 'Reveal in File Explorer')
                    : isMacintosh
                      ? localize2('revealInMac', 'Reveal in Finder')
                      : localize2('openContainer', 'Open Containing Folder'),
                menu: {
                    id: MenuId.TimelineItemContext,
                    group: '4_reveal',
                    order: 1,
                    when: ContextKeyExpr.and(
                        LOCAL_HISTORY_SINGLE_ITEM_MENU_CONTEXT_KEY,
                        ResourceContextKey.Scheme.isEqualTo(Schemas.file)
                    )
                }
            });
        }
        async run(accessor: ServicesAccessor, item: ITimelineCommandArgument): Promise<void> {
            const workingCopyHistoryService = accessor.get(IWorkingCopyHistoryService);
            const nativeHostService = accessor.get(INativeHostService);

            const { entry } = await findLocalHistoryEntry(workingCopyHistoryService, item);
            if (entry) {
                await nativeHostService.showItemInFolder(entry.location.with({ scheme: Schemas.file }).fsPath);
            }
        }
    }
);

//#endregion
