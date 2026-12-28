/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { file, write } from "bun";

const source = file(
  new URL(
    "../../../src/workbench/src/contrib/policyExport/common/policyDto.ts",
    import.meta.url,
  ),
);
await write(new URL("./policyDto.ts", import.meta.url), source);
