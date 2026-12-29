/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export async function loadReleaseNotesScript<
  T extends (...args: never[]) => unknown,
>(source: string): Promise<T> {
  const url = URL.createObjectURL(
    new Blob([`export default (${source});`], { type: "text/javascript" }),
  );
  try {
    const script: unknown = await import(url);
    if (
      !script ||
      typeof script !== "object" ||
      !("default" in script) ||
      typeof script.default !== "function"
    ) {
      throw new Error("Expected a release notes initializer");
    }
    return script.default as T;
  } finally {
    URL.revokeObjectURL(url);
  }
}
