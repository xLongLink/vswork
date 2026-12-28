/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import perf from "@vscode/vscode-perf";
import fs from "node:fs";
import path from "node:path";

const VSCODE_FOLDER = path.join(import.meta.dirname, "..", "..");

async function main() {
  const args = process.argv;
  let build: string | undefined;

  if (args.indexOf("--help") === -1 && args.indexOf("-h") === -1) {
    // get build arg from args
    let buildArgIndex = args.indexOf("--build");
    buildArgIndex = buildArgIndex === -1 ? args.indexOf("-b") : buildArgIndex;
    if (buildArgIndex === -1) {
      let runtimeArgIndex = args.indexOf("--runtime");
      runtimeArgIndex =
        runtimeArgIndex === -1 ? args.indexOf("-r") : runtimeArgIndex;
      if (runtimeArgIndex !== -1 && args[runtimeArgIndex + 1] !== "desktop") {
        console.error(
          "Please provide the --build argument. It is an executable file for desktop or a URL for web",
        );
        process.exit(1);
      }
      build = getLocalCLIPath();
    } else {
      build = args[buildArgIndex + 1];
      if (
        build !== "insider" &&
        build !== "stable" &&
        build !== "exploration"
      ) {
        build = getExePath(args[buildArgIndex + 1]);
      }
      args.splice(buildArgIndex + 1, 1);
    }

    args.push("--folder");
    args.push(VSCODE_FOLDER);
    args.push("--file");
    args.push(path.join(VSCODE_FOLDER, "package.json"));
  }

  if (build) {
    args.push("--build");
    args.push(build);
  }

  await perf.run();
  process.exit(0);
}

function getExePath(buildPath: string) {
  buildPath = path.normalize(path.resolve(buildPath));
  if (buildPath === path.normalize(getLocalCLIPath())) {
    return buildPath;
  }
  let relativeExePath;
  switch (process.platform) {
    case "darwin": {
      const product = JSON.parse(
        fs.readFileSync(
          path.join(buildPath, "Contents", "Resources", "app", "product.json"),
          "utf8",
        ),
      );
      relativeExePath = path.join("Contents", "MacOS", product.nameShort);
      if (!fs.existsSync(path.join(buildPath, relativeExePath))) {
        relativeExePath = path.join("Contents", "MacOS", "Electron");
      }
      break;
    }
    case "linux": {
      const product = JSON.parse(
        fs.readFileSync(
          path.join(buildPath, "resources", "app", "product.json"),
          "utf8",
        ),
      );
      relativeExePath = product.applicationName;
      break;
    }
    case "win32": {
      const product = JSON.parse(
        fs.readFileSync(
          path.join(buildPath, "resources", "app", "product.json"),
          "utf8",
        ),
      );
      relativeExePath = `${product.nameShort}.exe`;
      break;
    }
    default:
      throw new Error("Unsupported platform.");
  }
  return buildPath.endsWith(relativeExePath)
    ? buildPath
    : path.join(buildPath, relativeExePath);
}

function getLocalCLIPath() {
  return path.join(
    import.meta.dirname,
    process.platform === "win32" ? "code.bat" : "code.sh",
  );
}

await main();
