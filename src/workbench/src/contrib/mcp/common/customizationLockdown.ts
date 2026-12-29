/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type StrictPluginOnlyCustomization = boolean | null | undefined;

export function isStrictPluginOnlyCustomizationEnabled(value: StrictPluginOnlyCustomization): boolean {
    return value === true;
}
