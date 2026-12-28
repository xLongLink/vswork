/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { moduleIgnorePatterns } from "./dependencies.ts";
import {
  through,
  type ThroughStream,
  mapStreamSync,
  mapStream,
} from "./streams.ts";
import { filter as _filter, matchesFile } from "./fileTransforms.ts";
import path from "path";
import fs from "fs";
import { BuildFile } from "./buildFiles.ts";
import type { Transform } from "stream";
import * as tar from "tar";

const root = path.dirname(path.dirname(import.meta.dirname));

export interface ICancellationToken {
  isCancellationRequested(): boolean;
}

export function setExecutableBit(
  pattern?: string | string[],
): NodeJS.ReadWriteStream {
  const matches = pattern && matchesFile(pattern);
  return mapStreamSync<BuildFile, BuildFile>((f) => {
    if (matches && !matches(f)) {
      return f;
    }
    f.mode = 0o755;
    return f;
  });
}

export function toFileUri(filePath: string): string {
  const match = filePath.match(/^([a-z])\:(.*)$/i);

  if (match) {
    filePath = "/" + match[1].toUpperCase() + ":" + match[2];
  }

  return "file://" + filePath.replace(/\\/g, "/");
}

export function cleanNodeModules(rulePath: string): NodeJS.ReadWriteStream {
  const { excludes, includes } = moduleIgnorePatterns(rulePath);
  return _filter(["**", ...excludes, ...includes]);
}

export function loadSourcemaps(): NodeJS.ReadWriteStream {
  return mapStream<BuildFile, BuildFile>((file, done) => {
    if (file.sourceMap) {
      return done(undefined, file);
    }
    const contents = file.contents.toString();
    const match = /\/\/# sourceMappingURL=(.*)$/.exec(contents);
    if (!match) {
      file.sourceMap = {
        version: "3",
        names: [],
        mappings: "",
        sources: [file.relative.replaceAll("\\", "/")],
        sourcesContent: [contents],
      };
      return done(undefined, file);
    }
    file.contents = Buffer.from(contents.slice(0, match.index));
    fs.promises
      .readFile(path.join(path.dirname(file.path), match[1]), "utf8")
      .then((text) => {
        file.sourceMap = JSON.parse(text);
      })
      .then(() => done(undefined, file), done);
  });
}

export function updateDependencySourceMaps(
  baseUrl?: string,
): NodeJS.ReadWriteStream {
  return mapStreamSync<BuildFile, BuildFile>((file) => {
    if (file.path.endsWith(".js")) {
      const url = baseUrl
        ? `//# sourceMappingURL=${baseUrl}/${path.dirname(file.relative).replaceAll("\\", "/")}/$1`
        : "";
      file.contents = Buffer.from(
        file.contents
          .toString()
          .replace(/\n\/\/# sourceMappingURL=(.*)$/gm, url),
      );
    }
    return file;
  });
}

export function rimraf(dir: string): () => Promise<void> {
  const result = () =>
    fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5 });

  result.taskName = `clean-${path.basename(dir).toLowerCase()}`;
  return result;
}

export interface FilterStream extends NodeJS.ReadWriteStream {
  restore: ThroughStream;
}

export function filter(fn: (data: any) => boolean): FilterStream {
  const result = through(function (data) {
    if (fn(data)) {
      this.push(data);
    } else {
      result.restore.push(data);
    }
  }) as unknown as FilterStream;

  result.restore = through();
  return result;
}

export function streamToPromise(stream: NodeJS.ReadWriteStream): Promise<void> {
  return new Promise((c, e) => {
    stream.on("error", (err) => e(err));
    stream.on("end", () => c());
  });
}

export function getVersionedResourcesFolder(
  platform: string,
  commit: string,
): string {
  const productJson = JSON.parse(
    fs.readFileSync(path.join(root, "product.json"), "utf8"),
  );
  const useVersionedUpdate =
    platform === "win32" && productJson.win32VersionedUpdate;
  return useVersionedUpdate ? commit.substring(0, 10) : "";
}

export function untar(): Transform {
  return through(function (this: ThroughStream, f: BuildFile) {
    if (!f.contents || !Buffer.isBuffer(f.contents)) {
      this.emit("error", new Error("Expected file with Buffer contents"));
      return;
    }

    const self = this;
    const parser = new tar.Parser();

    parser.on("entry", (entry: tar.ReadEntry) => {
      if (entry.type === "File") {
        const chunks: Buffer[] = [];
        entry.on("data", (chunk: Buffer) => chunks.push(chunk));
        entry.on("end", () => {
          const file = new BuildFile({
            path: entry.path,
            contents: Buffer.concat(chunks),
            mode: entry.mode,
            mtime: entry.mtime,
          });
          self.push(file);
        });
      } else {
        entry.resume();
      }
    });

    parser.on("error", (err: Error) => self.emit("error", err));
    parser.end(f.contents);
  }) as Transform;
}
