/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from "assert";
import * as fs from "fs";
import { tmpdir } from "os";
import { errorHandler } from "@vswork/core/common/errors.js";
import { join } from "@vswork/core/common/path.js";
import { Promises } from "@vswork/core/node/pfs.js";
import { ensureNoDisposablesAreLeakedInTestSuite } from "@vswork/core/tests/common/utils.js";
import { getRandomTestPath } from "@vswork/core/tests/node/testUtils.js";
import { INativeEnvironmentService } from "@vswork/platform/environment/common/environment.js";
import { NullLogService } from "@vswork/platform/log/common/log.js";
import { IProductService } from "@vswork/platform/product/common/productService.js";
import { LanguagePackCachedDataCleaner } from "../../../../src/electron-utility/sharedProcess/contrib/languagePackCachedDataCleaner.js";

suite("LanguagePackCachedDataCleaner", () => {
  const disposables = ensureNoDisposablesAreLeakedInTestSuite();

  let testDir: string;

  setup(async () => {
    testDir = getRandomTestPath(
      tmpdir(),
      "vsctests",
      "languagePackCachedDataCleaner",
    );
    await fs.promises.mkdir(join(testDir, "clp"), { recursive: true });
  });

  teardown(async () => {
    await Promises.rm(testDir);
  });

  test("ignores an installed language pack without cached data", async () => {
    await fs.promises.writeFile(
      join(testDir, "languagepacks.json"),
      JSON.stringify({
        de: {
          hash: "language-pack-hash",
          extensions: [],
        },
      }),
    );

    const environmentService = {
      isBuilt: false,
      userDataPath: testDir,
    } as INativeEnvironmentService;
    const productService = {
      quality: "insider",
    } as IProductService;
    const unexpectedErrors: unknown[] = [];
    const unexpectedErrorHandler = errorHandler.getUnexpectedErrorHandler();
    errorHandler.setUnexpectedErrorHandler((error) =>
      unexpectedErrors.push(error),
    );

    try {
      const cleaner = disposables.add(
        new LanguagePackCachedDataCleaner(
          environmentService,
          new NullLogService(),
          productService,
        ),
      );
      await cleaner.cleanUpLanguagePackCache();

      assert.deepStrictEqual(unexpectedErrors, []);
    } finally {
      errorHandler.setUnexpectedErrorHandler(unexpectedErrorHandler);
    }
  });
});
