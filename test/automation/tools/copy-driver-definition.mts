/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir, writeFile } from 'node:fs/promises';
import driver from '../../../src/vs/workbench/services/driver/common/driver.ts' with { type: 'text' };

const definition = /\/\/\*START([\s\S]*?)\/\/\*END/.exec(driver)?.[1].trim();
if (!definition) {
	throw new Error('Missing driver definition between //*START and //*END in driver.ts');
}

const contents = `/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

${definition}
`;

await mkdir(new URL('../out/', import.meta.url), { recursive: true });
await writeFile(new URL('../src/driver.d.ts', import.meta.url), contents);
await writeFile(new URL('../out/driver.d.ts', import.meta.url), contents);
