/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from "path";
import { type RawSourceMap, SourceMapConsumer } from "source-map";

export const desktopWorkbenchEntryPoint = "vs/workbench/workbench.desktop.main";

export const fileHeader = `/*!--------------------------------------------------------
 * Copyright (C) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------*/`;

/** Blink widens and rehashes the decoded startup script when it encounters a character above U+00FF. */
export function assertOneByteStartupBundle(
  file: string,
  code: string,
  readSourceMap?: () => string,
): void {
  const match = /[\u0100-\u{10FFFF}]/u.exec(code);
  if (!match) {
    return;
  }

  const lines = code.slice(0, match.index).split("\n");
  const line = lines.length;
  const column = lines[line - 1].length;
  const generated = `${path.relative(process.cwd(), file)}:${line}:${column + 1}`;
  const original =
    readSourceMap &&
    new SourceMapConsumer(
      JSON.parse(readSourceMap()) as RawSourceMap,
    ).originalPositionFor({
      line,
      column,
    });
  const location = original?.source
    ? `${path.relative(process.cwd(), path.resolve(path.dirname(file), original.source))}:${original.line}:${original.column + 1} (${generated})`
    : generated;
  const point = match[0]
    .codePointAt(0)!
    .toString(16)
    .toUpperCase()
    .padStart(4, "0");
  throw new Error(
    `${location}: U+${point} widens the desktop workbench startup bundle. Use a Unicode escape in a regex literal or keep retained comments within Latin-1.`,
  );
}
