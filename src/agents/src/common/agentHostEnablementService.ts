/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable } from '@vswork/core/common/observable.js';
import * as nls from '@vswork/core/nls.js';
import { RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

/** Context key set by {@link IAgentHostEnablementService}. Use in `when` clauses to gate Agent Host UI. */
export const AGENT_HOST_ENABLED_CONTEXT_KEY = new RawContextKey<boolean>('agentHostEnabled', false, {
    type: 'boolean',
    description: nls.localize(
        'agentHostEnabled',
        'Whether Agent Host features are available and AI features are enabled in this window.'
    )
});

/** Effective setting or experiment value for the existing-session harness indicator in the main VS Code window. */
export const AGENT_HOST_EXISTING_SESSION_HARNESS_PICKER_ENABLED_CONTEXT_KEY = new RawContextKey<boolean>(
    'agentHostExistingSessionHarnessPickerEnabled',
    false,
    {
        type: 'boolean',
        description: nls.localize(
            'agentHostExistingSessionHarnessPickerEnabled',
            'Whether existing Agent Host sessions in the main VS Code window show the current harness as a disabled picker.'
        )
    }
);

export const IAgentHostEnablementService = createDecorator<IAgentHostEnablementService>('agentHostEnablementService');

export interface IAgentHostEnablementService {
    readonly _serviceBrand: undefined;
    /**
     * Whether Agent Host features are available and AI features are enabled in this window.
     */
    readonly enabled: IObservable<boolean>;
    /**
     * Whether an enterprise has mandated the Copilot SDK sandbox floor through managed settings
     * (`sandbox.enabled`). The runtime owns composing and enforcing that floor; VS Code reads it
     * to display sandbox state. Like non-empty managed permission deny rules, this floor requires
     * Copilot Agent Host for new requests; existing Local history remains readable.
     * A user- or workspace-level sandbox opt-in does not set this.
     */
    readonly managedSandboxEnforced: IObservable<boolean>;
    readonly managedSandboxAllowsBypass: IObservable<boolean>;
}
