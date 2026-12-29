/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { AgentPluginsViewsContribution } from './agentPluginsView.js';

registerWorkbenchContribution2(
    AgentPluginsViewsContribution.ID,
    AgentPluginsViewsContribution,
    WorkbenchPhase.AfterRestored
);
