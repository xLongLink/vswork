/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from "@vswork/core/common/event.js";
import { VSBuffer } from "@vswork/core/common/buffer.js";
import {
  registerSingleton,
  InstantiationType,
} from "@vswork/platform/instantiation/common/extensions.js";
import {
  ILocalTranscriptionModelStatus,
  ILocalTranscriptionResult,
  ILocalTranscriptionService,
  LocalTranscriptionModelState,
} from "@vswork/platform/localTranscription/common/localTranscription.js";

/**
 * Web/no-op implementation: on-device transcription requires a utility process,
 * which is not available on web. `isSupported` is false, so dictation is simply
 * unavailable there — there is no cloud fallback (that transport was removed).
 */
export class NullLocalTranscriptionService implements ILocalTranscriptionService {
  declare readonly _serviceBrand: undefined;

  readonly isSupported = false;

  readonly onDidChangeModelStatus: Event<ILocalTranscriptionModelStatus> =
    Event.None;
  readonly onDidTranscribe: Event<ILocalTranscriptionResult> = Event.None;

  getModelStatus(): Promise<ILocalTranscriptionModelStatus> {
    return Promise.resolve({
      state: LocalTranscriptionModelState.Error,
      error: "unsupported",
    });
  }

  importModel(): Promise<never> {
    return Promise.reject(
      new Error(
        "On-device transcription is not supported in this environment.",
      ),
    );
  }

  start(): Promise<void> {
    return Promise.reject(
      new Error(
        "On-device transcription is not supported in this environment.",
      ),
    );
  }

  async pushAudio(_chunk: VSBuffer): Promise<void> {}

  stop(): Promise<string> {
    return Promise.resolve("");
  }

  async cancel(): Promise<void> {}
}

registerSingleton(
  ILocalTranscriptionService,
  NullLocalTranscriptionService,
  InstantiationType.Delayed,
);
