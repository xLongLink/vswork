declare module "graceful-fs" {
  export function gracefulify(
    fs: typeof import("node:fs"),
  ): typeof import("node:fs");
}
