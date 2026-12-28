/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from "fs";

export function writeBunLockfile(
  file: string,
  packages: Record<
    string,
    { readonly version: string; readonly integrity?: string }
  >,
): void {
  const entries = Object.entries(packages);
  fs.writeFileSync(
    file,
    JSON.stringify({
      lockfileVersion: 2,
      workspaces: {
        "": {
          optionalDependencies: Object.fromEntries(
            entries.map(([name, pkg]) => [name, pkg.version]),
          ),
        },
      },
      packages: Object.fromEntries(
        entries.map(([name, pkg]) => [
          name,
          [name + "@" + pkg.version, "", {}, pkg.integrity],
        ]),
      ),
    }),
  );
}
