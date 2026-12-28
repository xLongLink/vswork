/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { replace, rename } from "../../../build/lib/fileTransforms.ts";
import { through, merge } from "../../../build/lib/streams.ts";
import { readFiles, writeFiles } from "../../../build/lib/buildFiles.ts";
import { rimraf } from "../../../build/lib/util.ts";
import { getVersion } from "../../../build/lib/getVersion.ts";
import * as task from "../../../build/lib/task.ts";
import packageJson from "../../../package.json" with { type: "json" };
import product from "../../../product.json" with { type: "json" };
import { getDependencies } from "../../../build/linux/dependencies-generator.ts";
import { recommendedDeps as debianRecommendedDependencies } from "../../../build/linux/debian/dep-lists.ts";
import { recommendedDeps as rpmRecommendedDependencies } from "../../../build/linux/rpm/dep-lists.ts";
import * as path from "path";
import { globSync } from "node:fs";
import { $ } from "bun";

const root = path.resolve(import.meta.dirname, "../../..");
const commit = getVersion(root);
const linuxDesktopName = product.linuxDesktopName;

const linuxPackageRevision = Math.floor(new Date().getTime() / 1000);

function getDebPackageArch(arch: string): string {
  switch (arch) {
    case "x64":
      return "amd64";
    case "armhf":
      return "armhf";
    case "arm64":
      return "arm64";
    default:
      throw new Error(`Unknown arch: ${arch}`);
  }
}

function prepareDebPackage(arch: string) {
  const binaryDir = "../VSCode-linux-" + arch;
  const debArch = getDebPackageArch(arch);
  const destination =
    ".build/linux/deb/" +
    debArch +
    "/" +
    product.applicationName +
    "-" +
    debArch;

  return async function () {
    const dependencies = await getDependencies(
      "deb",
      binaryDir,
      product.applicationName,
      debArch,
    );

    const desktop = readFiles("src/desktop/packaging/linux/code.desktop", {
      base: ".",
    }).pipe(rename(`usr/share/applications/${linuxDesktopName}.desktop`));

    const desktopUrlHandler = readFiles(
      "src/desktop/packaging/linux/code-url-handler.desktop",
      { base: "." },
    ).pipe(
      rename(`usr/share/applications/${linuxDesktopName}.UrlHandler.desktop`),
    );

    const desktops = merge(desktop, desktopUrlHandler)
      .pipe(replace("@@NAME_LONG@@", product.nameLong))
      .pipe(replace("@@NAME_SHORT@@", product.nameShort))
      .pipe(replace("@@DESKTOP_NAME@@", linuxDesktopName))
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(
        replace(
          "@@EXEC@@",
          `/usr/share/${product.applicationName}/${product.applicationName}`,
        ),
      )
      .pipe(replace("@@ICON@@", product.linuxIconName))
      .pipe(replace("@@URLPROTOCOL@@", product.urlProtocol));

    const appdata = readFiles("src/desktop/packaging/linux/code.appdata.xml", {
      base: ".",
    })
      .pipe(replace("@@NAME_LONG@@", product.nameLong))
      .pipe(replace("@@NAME@@", linuxDesktopName))
      .pipe(replace("@@LICENSE@@", product.licenseName))
      .pipe(rename(`usr/share/appdata/${linuxDesktopName}.appdata.xml`));

    const workspaceMime = readFiles(
      "src/desktop/packaging/linux/code-workspace.xml",
      { base: "." },
    )
      .pipe(replace("@@NAME_LONG@@", product.nameLong))
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(
        rename(
          "usr/share/mime/packages/" +
            product.applicationName +
            "-workspace.xml",
        ),
      );

    const icon = readFiles("src/resources/linux/code.png", {
      base: "src",
    }).pipe(rename("usr/share/pixmaps/" + product.linuxIconName + ".png"));

    const bash_completion = readFiles("src/resources/completions/bash/code")
      .pipe(replace("@@APPNAME@@", product.applicationName))
      .pipe(
        rename(
          "usr/share/bash-completion/completions/" + product.applicationName,
        ),
      );

    const zsh_completion = readFiles("src/resources/completions/zsh/_code")
      .pipe(replace("@@APPNAME@@", product.applicationName))
      .pipe(
        rename("usr/share/zsh/vendor-completions/_" + product.applicationName),
      );

    const code = readFiles(binaryDir + "/**/*", { base: binaryDir }).pipe(
      rename(function (p) {
        p.dirname = "usr/share/" + product.applicationName + "/" + p.dirname;
      }),
    );

    let size =
      globSync("**/*", { cwd: binaryDir, withFileTypes: true }).filter(
        (entry) => entry.isDirectory(),
      ).length * 4096;
    const control = code.pipe(
      through(
        function (f) {
          size += f.contents.length;
        },
        function (done) {
          readFiles("src/desktop/packaging/linux/debian/control.template", {
            base: ".",
          })
            .pipe(replace("@@NAME@@", product.applicationName))
            .pipe(
              replace(
                "@@VERSION@@",
                packageJson.version + "-" + linuxPackageRevision,
              ),
            )
            .pipe(replace("@@ARCHITECTURE@@", debArch))
            .pipe(replace("@@DEPENDS@@", dependencies.join(", ")))
            .pipe(
              replace(
                "@@RECOMMENDS@@",
                debianRecommendedDependencies.join(", "),
              ),
            )
            .pipe(
              replace("@@INSTALLEDSIZE@@", Math.ceil(size / 1024).toString()),
            )
            .pipe(rename("DEBIAN/control"))
            .on("data", (file) => this.push(file))
            .once("error", done)
            .once("end", done);
        },
      ),
    );

    const prerm = readFiles(
      "src/desktop/packaging/linux/debian/prerm.template",
      { base: "." },
    )
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(rename("DEBIAN/prerm"));

    const postrm = readFiles(
      "src/desktop/packaging/linux/debian/postrm.template",
      { base: "." },
    )
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(rename("DEBIAN/postrm"));

    const postinst = readFiles(
      "src/desktop/packaging/linux/debian/postinst.template",
      { base: "." },
    )
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(replace("@@ARCHITECTURE@@", debArch))
      .pipe(rename("DEBIAN/postinst"));

    const templates = readFiles(
      "src/desktop/packaging/linux/debian/templates.template",
      { base: "." },
    )
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(rename("DEBIAN/templates"));

    const all = merge(
      control,
      templates,
      postinst,
      postrm,
      prerm,
      desktops,
      appdata,
      workspaceMime,
      icon,
      bash_completion,
      zsh_completion,
      code,
    );

    return all.pipe(writeFiles(destination));
  };
}

function buildDebPackage(arch: string) {
  const debArch = getDebPackageArch(arch);
  const cwd = `.build/linux/deb/${debArch}`;
  const folder = `${product.applicationName}-${debArch}`;

  return async () => {
    await $`chmod 755 ${folder}/DEBIAN/{postinst,prerm,postrm}`.cwd(cwd);
    await $`chmod 644 ${folder}/usr/share/applications/*.desktop`.cwd(cwd);
    await $`mkdir -p deb`.cwd(cwd);
    await $`fakeroot dpkg-deb -Zxz -b ${folder} deb`.cwd(cwd);
  };
}

function getRpmBuildPath(rpmArch: string): string {
  return ".build/linux/rpm/" + rpmArch + "/rpmbuild";
}

function getRpmPackageArch(arch: string): string {
  switch (arch) {
    case "x64":
      return "x86_64";
    case "armhf":
      return "armv7hl";
    case "arm64":
      return "aarch64";
    default:
      throw new Error(`Unknown arch: ${arch}`);
  }
}

function prepareRpmPackage(arch: string) {
  const binaryDir = "../VSCode-linux-" + arch;
  const rpmArch = getRpmPackageArch(arch);
  const stripBinary = process.env["STRIP"] ?? "/usr/bin/strip";

  return async function () {
    const dependencies = await getDependencies(
      "rpm",
      binaryDir,
      product.applicationName,
      rpmArch,
    );

    const desktop = readFiles("src/desktop/packaging/linux/code.desktop", {
      base: ".",
    }).pipe(rename(`BUILD/usr/share/applications/${linuxDesktopName}.desktop`));

    const desktopUrlHandler = readFiles(
      "src/desktop/packaging/linux/code-url-handler.desktop",
      { base: "." },
    ).pipe(
      rename(
        `BUILD/usr/share/applications/${linuxDesktopName}.UrlHandler.desktop`,
      ),
    );

    const desktops = merge(desktop, desktopUrlHandler)
      .pipe(replace("@@NAME_LONG@@", product.nameLong))
      .pipe(replace("@@NAME_SHORT@@", product.nameShort))
      .pipe(replace("@@DESKTOP_NAME@@", linuxDesktopName))
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(
        replace(
          "@@EXEC@@",
          `/usr/share/${product.applicationName}/${product.applicationName}`,
        ),
      )
      .pipe(replace("@@ICON@@", product.linuxIconName))
      .pipe(replace("@@URLPROTOCOL@@", product.urlProtocol));

    const appdata = readFiles("src/desktop/packaging/linux/code.appdata.xml", {
      base: ".",
    })
      .pipe(replace("@@NAME_LONG@@", product.nameLong))
      .pipe(replace("@@NAME@@", linuxDesktopName))
      .pipe(replace("@@LICENSE@@", product.licenseName))
      .pipe(rename(`BUILD/usr/share/appdata/${linuxDesktopName}.appdata.xml`));

    const workspaceMime = readFiles(
      "src/desktop/packaging/linux/code-workspace.xml",
      { base: "." },
    )
      .pipe(replace("@@NAME_LONG@@", product.nameLong))
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(
        rename(
          "BUILD/usr/share/mime/packages/" +
            product.applicationName +
            "-workspace.xml",
        ),
      );

    const icon = readFiles("src/resources/linux/code.png", {
      base: "src",
    }).pipe(
      rename("BUILD/usr/share/pixmaps/" + product.linuxIconName + ".png"),
    );

    const bash_completion = readFiles("src/resources/completions/bash/code")
      .pipe(replace("@@APPNAME@@", product.applicationName))
      .pipe(
        rename(
          "BUILD/usr/share/bash-completion/completions/" +
            product.applicationName,
        ),
      );

    const zsh_completion = readFiles("src/resources/completions/zsh/_code")
      .pipe(replace("@@APPNAME@@", product.applicationName))
      .pipe(
        rename(
          "BUILD/usr/share/zsh/site-functions/_" + product.applicationName,
        ),
      );

    const code = readFiles(binaryDir + "/**/*", { base: binaryDir }).pipe(
      rename(function (p) {
        p.dirname =
          "BUILD/usr/share/" + product.applicationName + "/" + p.dirname;
      }),
    );

    const spec = readFiles(
      "src/desktop/packaging/linux/rpm/code.spec.template",
      { base: "." },
    )
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(replace("@@NAME_LONG@@", product.nameLong))
      .pipe(replace("@@DESKTOP_NAME@@", linuxDesktopName))
      .pipe(replace("@@ICON@@", product.linuxIconName))
      .pipe(replace("@@VERSION@@", packageJson.version))
      .pipe(replace("@@RELEASE@@", linuxPackageRevision.toString()))
      .pipe(replace("@@ARCHITECTURE@@", rpmArch))
      .pipe(replace("@@LICENSE@@", product.licenseName))
      .pipe(
        replace(
          "@@QUALITY@@",
          (product as typeof product & { quality?: string }).quality ||
            "@@QUALITY@@",
        ),
      )
      .pipe(
        replace(
          "@@UPDATEURL@@",
          (product as typeof product & { updateUrl?: string }).updateUrl ||
            "@@UPDATEURL@@",
        ),
      )
      .pipe(replace("@@DEPENDENCIES@@", dependencies.join(", ")))
      .pipe(replace("@@RECOMMENDS@@", rpmRecommendedDependencies.join(", ")))
      .pipe(replace("@@STRIP@@", stripBinary))
      .pipe(rename("SPECS/" + product.applicationName + ".spec"));

    const specIcon = readFiles("src/desktop/packaging/linux/rpm/code.xpm", {
      base: ".",
    }).pipe(rename("SOURCES/" + product.applicationName + ".xpm"));

    const all = merge(
      code,
      desktops,
      appdata,
      workspaceMime,
      icon,
      bash_completion,
      zsh_completion,
      spec,
      specIcon,
    );

    return all.pipe(writeFiles(getRpmBuildPath(rpmArch)));
  };
}

function buildRpmPackage(arch: string) {
  const rpmArch = getRpmPackageArch(arch);
  const rpmBuildPath = getRpmBuildPath(rpmArch);
  const rpmOut = `${rpmBuildPath}/RPMS/${rpmArch}`;
  const destination = `.build/linux/rpm/${rpmArch}`;

  return async () => {
    await $`mkdir -p ${destination}`;
    await $`HOME=${path.resolve(destination)} rpmbuild -bb ${rpmBuildPath}/SPECS/${product.applicationName}.spec --target=${rpmArch}`;
    await $`cp ${rpmOut}/*.rpm ${destination}/`;
  };
}

function getSnapBuildPath(arch: string): string {
  return `.build/linux/snap/${arch}/${product.applicationName}-${arch}`;
}

type LinuxPackageArchitecture = "x64" | "arm64" | "armhf";
type SnapArchitecture = "x64" | "arm64";

const snapArchitectureConfig: Record<
  SnapArchitecture,
  {
    architecture: string;
    buildOn: string[];
    multiarch: string;
  }
> = {
  x64: {
    architecture: "amd64",
    buildOn: ["amd64"],
    multiarch: "x86_64-linux-gnu",
  },
  arm64: {
    architecture: "arm64",
    buildOn: ["amd64", "arm64"],
    multiarch: "aarch64-linux-gnu",
  },
};

function prepareSnapPackage(arch: SnapArchitecture) {
  const binaryDir = "../VSCode-linux-" + arch;
  const destination = getSnapBuildPath(arch);
  const { architecture, buildOn, multiarch } = snapArchitectureConfig[arch];

  return function () {
    // A desktop file that is placed in snap/gui will be placed into meta/gui verbatim.
    const desktop = readFiles("src/desktop/packaging/linux/code.desktop", {
      base: ".",
    }).pipe(rename(`snap/gui/${product.applicationName}.desktop`));

    // A desktop file that is placed in snap/gui will be placed into meta/gui verbatim.
    const desktopUrlHandler = readFiles(
      "src/desktop/packaging/linux/code-url-handler.desktop",
      { base: "." },
    ).pipe(rename(`snap/gui/${product.applicationName}-url-handler.desktop`));

    const desktops = merge(desktop, desktopUrlHandler)
      .pipe(replace("@@NAME_LONG@@", product.nameLong))
      .pipe(replace("@@NAME_SHORT@@", product.nameShort))
      .pipe(
        replace(
          "@@DESKTOP_NAME@@",
          `${product.applicationName}_${product.applicationName}`,
        ),
      )
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(replace("@@EXEC@@", `${product.applicationName} --force-user-env`))
      .pipe(
        replace("@@ICON@@", `\${SNAP}/meta/gui/${product.linuxIconName}.png`),
      )
      .pipe(replace("@@URLPROTOCOL@@", product.urlProtocol));

    // An icon that is placed in snap/gui will be placed into meta/gui verbatim.
    const icon = readFiles("src/resources/linux/code.png", {
      base: "src",
    }).pipe(rename(`snap/gui/${product.linuxIconName}.png`));

    const code = readFiles(binaryDir + "/**/*", { base: binaryDir }).pipe(
      rename(function (p) {
        p.dirname = `usr/share/${product.applicationName}/${p.dirname}`;
      }),
    );

    const snapcraft = readFiles(
      "src/desktop/packaging/linux/snap/snapcraft.yaml",
      { base: "." },
    )
      .pipe(replace("@@NAME@@", product.applicationName))
      .pipe(replace("@@VERSION@@", commit!.substr(0, 8)))
      // Possible run-on values https://snapcraft.io/docs/architectures
      .pipe(replace("@@ARCHITECTURE@@", architecture))
      .pipe(replace("@@BUILD_ON@@", buildOn.join(", ")))
      .pipe(replace("@@MULTIARCH@@", multiarch))
      .pipe(rename("snap/snapcraft.yaml"));

    const electronLaunch = readFiles(
      "src/desktop/packaging/linux/snap/electron-launch",
      { base: "." },
    ).pipe(rename("electron-launch"));

    const all = merge(desktops, icon, code, snapcraft, electronLaunch);

    return all.pipe(writeFiles(destination));
  };
}

function buildSnapPackage(arch: SnapArchitecture) {
  const cwd = getSnapBuildPath(arch);
  return async () => {
    await $`snapcraft`.cwd(cwd);
  };
}

const BUILD_TARGETS: readonly { arch: LinuxPackageArchitecture }[] = [
  { arch: "x64" },
  { arch: "armhf" },
  { arch: "arm64" },
];

BUILD_TARGETS.forEach(({ arch }) => {
  const debArch = getDebPackageArch(arch);
  const prepareDebTask = task.define(
    `vscode-linux-${arch}-prepare-deb`,
    task.series(rimraf(`.build/linux/deb/${debArch}`), prepareDebPackage(arch)),
  );
  task.task(prepareDebTask);
  const buildDebTask = task.define(
    `vscode-linux-${arch}-build-deb`,
    buildDebPackage(arch),
  );
  task.task(buildDebTask);

  const rpmArch = getRpmPackageArch(arch);
  const prepareRpmTask = task.define(
    `vscode-linux-${arch}-prepare-rpm`,
    task.series(rimraf(`.build/linux/rpm/${rpmArch}`), prepareRpmPackage(arch)),
  );
  task.task(prepareRpmTask);
  const buildRpmTask = task.define(
    `vscode-linux-${arch}-build-rpm`,
    buildRpmPackage(arch),
  );
  task.task(buildRpmTask);
});

const SNAP_BUILD_TARGETS: readonly { arch: SnapArchitecture }[] = [
  { arch: "x64" },
  { arch: "arm64" },
];

SNAP_BUILD_TARGETS.forEach(({ arch }) => {
  const prepareSnapTask = task.define(
    `vscode-linux-${arch}-prepare-snap`,
    task.series(rimraf(`.build/linux/snap/${arch}`), prepareSnapPackage(arch)),
  );
  task.task(prepareSnapTask);
  const buildSnapTask = task.define(
    `vscode-linux-${arch}-build-snap`,
    task.series(prepareSnapTask, buildSnapPackage(arch)),
  );
  task.task(buildSnapTask);
});
