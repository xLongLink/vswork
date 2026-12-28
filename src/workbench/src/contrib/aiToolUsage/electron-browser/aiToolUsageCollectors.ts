/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { context } from "@vswork/core/parts/sandbox/electron-browser/globals.js";
import { getLaunchEnvironmentTools } from "../common/aiToolFingerprints.js";
import {
  AiToolSignal,
  IAiToolSnapshot,
  IAiToolSnapshotCollector,
} from "../common/aiToolUsage.js";

/**
 * Whether this window was opened by `code` running inside an AI coding tool,
 * based on the environment of that `code` invocation.
 */
export class LaunchEnvironmentCollector implements IAiToolSnapshotCollector {
  async collect(): Promise<IAiToolSnapshot> {
    const env = context.configuration()?.userEnv ?? {};
    return {
      evidence: getLaunchEnvironmentTools(env).map((tool) => ({
        tool,
        signal: AiToolSignal.LaunchEnvironment,
        strength: 1,
      })),
    };
  }
}
