/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as vscode from 'vscode';
import {
    getExperimentationService,
    IExperimentationService,
    IExperimentationTelemetry,
    TargetPopulation
} from 'vscode-tas-client';

export async function createExperimentationService(
    context: vscode.ExtensionContext,
    experimentationTelemetry: IExperimentationTelemetry,
    isPreRelease: boolean
): Promise<IExperimentationService> {
    const id = context.extension.id;
    const manifest: unknown = context.extension.packageJSON;
    if (!manifest || typeof manifest !== 'object' || !('version' in manifest) || typeof manifest.version !== 'string') {
        throw new Error('Missing extension version');
    }
    const version = manifest.version;

    const service = getExperimentationService(
        id,
        version,
        isPreRelease ? TargetPopulation.Insiders : TargetPopulation.Public,
        experimentationTelemetry,
        context.globalState
    );
    await service.initializePromise;
    await service.initialFetch;
    return service;
}
