/* SPDX-License-Identifier: MIT */

import { rm } from "node:fs/promises";
import {
  buildExtensionMedia,
  packageLocalExtensions,
  packageMarketplaceExtensions,
} from "../../../build/lib/extensions.ts";

export async function packageDesktopExtensions() {
  await rm(new URL("../../../.build/extensions", import.meta.url), {
    recursive: true,
    force: true,
    maxRetries: 5,
  });
  await packageMarketplaceExtensions(false);
  await packageLocalExtensions(false);
}

export async function packageWebExtensions() {
  await rm(new URL("../../../.build/web/extensions", import.meta.url), {
    recursive: true,
    force: true,
    maxRetries: 5,
  });
  await packageLocalExtensions(true);
  await packageMarketplaceExtensions(true);
  await buildExtensionMedia(false, ".build/web/extensions");
}

if (import.meta.main) {
  await (process.argv.includes("--web")
    ? packageWebExtensions()
    : packageDesktopExtensions());
}
