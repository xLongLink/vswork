/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Application, Logger } from '../../../../automation';
import { installAllHandlers } from '../../utils';

export function setup(logger: Logger) {
    describe('Chat Disabled', () => {
        installAllHandlers(logger);

        it('keeps chat out of the editor even with legacy AI settings', async function () {
            const app = this.app;
            await checkEditor(app);
            await app.workbench.settingsEditor.addUserSetting('chat.disableAIFeatures', 'false');
            await app.restart();
            await checkEditor(app);
        });
    });
}

async function checkEditor(app: Application): Promise<void> {
    await app.code.waitForElement('.monaco-workbench.noauxiliarybar');
    const unexpected = new Set<string>();
    for (const term of ['chat', 'agent', 'copilot', 'mcp']) {
        for (const command of await app.workbench.quickaccess.getVisibleCommandNames(term)) {
            if (/Chat|Agent|Copilot|MCP/.test(command)) {
                unexpected.add(command);
            }
        }
    }
    if (unexpected.size) {
        throw new Error('Unexpected AI commands: ' + [...unexpected].join(', '));
    }
}
