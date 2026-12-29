/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isCancellationError } from '@vswork/core/common/errors.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';

import { toNotificationError } from '../common/sessionErrors.js';

export async function cloneRepository(
    commandService: ICommandService,
    notificationService: INotificationService,
    url: string
): Promise<URI | undefined> {
    try {
        const repositoryPath = await commandService.executeCommand<string>('git.clone', url, undefined, {
            postCloneAction: 'none',
            returnRepositoryPath: true
        });
        if (repositoryPath?.endsWith('.code-workspace')) {
            notificationService.error(
                localize(
                    'cloneRepository.workspaceFile',
                    'The selected clone is a workspace file. Choose the repository again to select a repository folder.'
                )
            );
            return undefined;
        }
        return repositoryPath ? URI.file(repositoryPath) : undefined;
    } catch (error) {
        if (!isCancellationError(error)) {
            notificationService.error(toNotificationError(error));
        }
        return undefined;
    }
}
