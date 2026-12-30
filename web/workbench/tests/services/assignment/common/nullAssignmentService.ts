/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';

import {
    IAssignmentFilter,
    ITreatmentWithAssignment,
    IWorkbenchAssignmentService
} from '../../../../src/services/assignment/common/assignmentService.js';

export class NullWorkbenchAssignmentService implements IWorkbenchAssignmentService {
    _serviceBrand: undefined;

    readonly onDidRefetchAssignments: Event<void> = Event.None;

    getCurrentExperiments(): Promise<string[] | undefined> {
        return Promise.resolve([]);
    }

    getTreatment<T extends string | number | boolean>(_name: string): Promise<T | undefined> {
        return Promise.resolve(undefined);
    }

    async getTreatmentWithAssignment<T extends string | number | boolean>(
        name: string
    ): Promise<ITreatmentWithAssignment<T>> {
        return { value: await this.getTreatment<T>(name), hasAssignment: Promise.resolve(false) };
    }

    addTelemetryAssignmentFilter(_filter: IAssignmentFilter): void {}
}
