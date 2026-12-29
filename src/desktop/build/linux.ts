/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { globSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import { type BuildFile, readFiles, removeOutput, writeFiles } from '@vswork/core/build/buildFiles.ts';
import { packageFile } from '@vswork/core/build/fileTransforms.ts';
import { getVersion } from '@vswork/core/build/getVersion.ts';
import { $ } from 'bun';

import packageJson from '../../../package.json' with { type: 'json' };
import product from '../../../product.json' with { type: 'json' };
import { recommendedDeps as debianRecommendedDependencies } from '../packaging/linux/debian/dep-lists.ts';
import { getDependencies } from '../packaging/linux/dependencies-generator.ts';
import { recommendedDeps as rpmRecommendedDependencies } from '../packaging/linux/rpm/dep-lists.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const { applicationName: name, linuxDesktopName, linuxIconName } = product;
const templates = 'src/desktop/packaging/linux';
const linuxPackageRevision = Math.floor(Date.now() / 1000);
const desktopValues = {
    NAME: name,
    NAME_LONG: product.nameLong,
    DESKTOP_NAME: linuxDesktopName,
    ICON: linuxIconName,
    EXEC: `/usr/share/${name}/${name}`,
    URLPROTOCOL: product.urlProtocol
};

async function installBinaries(binaryDir: string, destination: string) {
    const files = readFiles(`${binaryDir}/**/*`, { base: binaryDir });
    let size = 0;
    files.on('data', (file: BuildFile) => {
        size += file.contents.length;
    });
    await pipeline(files, writeFiles(`${destination}/usr/share/${name}`));
    return size;
}

async function installResources(destination: string, zshDir: string) {
    const files = await Promise.all([
        packageFile(`${templates}/code.desktop`, `applications/${linuxDesktopName}.desktop`, desktopValues),
        packageFile(
            `${templates}/code-url-handler.desktop`,
            `applications/${linuxDesktopName}.UrlHandler.desktop`,
            desktopValues
        ),
        packageFile(`${templates}/code.appdata.xml`, `appdata/${linuxDesktopName}.appdata.xml`, {
            NAME_LONG: product.nameLong,
            NAME: linuxDesktopName,
            LICENSE: product.licenseName
        }),
        packageFile(`${templates}/code-workspace.xml`, `mime/packages/${name}-workspace.xml`, desktopValues),
        packageFile('src/desktop/resources/linux/code.png', `pixmaps/${linuxIconName}.png`),
        packageFile('src/desktop/resources/completions/bash/code', `bash-completion/completions/${name}`, {
            APPNAME: name
        }),
        packageFile('src/desktop/resources/completions/zsh/_code', `zsh/${zshDir}/_${name}`, { APPNAME: name })
    ]);
    await pipeline(files, writeFiles(`${destination}/usr/share`));
}

const architectures = {
    x64: { deb: 'amd64', rpm: 'x86_64' },
    armhf: { deb: 'armhf', rpm: 'armv7hl' },
    arm64: { deb: 'arm64', rpm: 'aarch64' }
};

async function prepareDebPackage(binaryDir: string, debArch: string, destination: string) {
    const dependencies = await getDependencies('deb', binaryDir, name, debArch);
    const directories = globSync('**/*', { cwd: binaryDir, withFileTypes: true }).filter((entry) =>
        entry.isDirectory()
    );
    const bytes = await installBinaries(binaryDir, destination);
    await installResources(destination, 'vendor-completions');
    const files = await Promise.all([
        packageFile(`${templates}/debian/control.template`, 'control', {
            NAME: name,
            VERSION: `${packageJson.version}-${linuxPackageRevision}`,
            ARCHITECTURE: debArch,
            DEPENDS: dependencies.join(', '),
            RECOMMENDS: debianRecommendedDependencies.join(', '),
            INSTALLEDSIZE: String(Math.ceil(bytes / 1024) + directories.length * 4)
        }),
        ...['prerm', 'postrm', 'postinst', 'templates'].map((script) =>
            packageFile(`${templates}/debian/${script}.template`, script, { NAME: name, ARCHITECTURE: debArch })
        )
    ]);
    await pipeline(files, writeFiles(`${destination}/DEBIAN`));
}

async function buildDebPackage(cwd: string, folder: string) {
    await $`chmod 755 ${folder}/DEBIAN/{postinst,prerm,postrm}`.cwd(cwd);
    await $`chmod 644 ${folder}/usr/share/applications/*.desktop`.cwd(cwd);
    await $`mkdir -p deb`.cwd(cwd);
    await $`fakeroot dpkg-deb -Zxz -b ${folder} deb`.cwd(cwd);
}

async function prepareRpmPackage(binaryDir: string, rpmArch: string, destination: string) {
    const dependencies = await getDependencies('rpm', binaryDir, name, rpmArch);
    await installBinaries(binaryDir, `${destination}/BUILD`);
    await installResources(`${destination}/BUILD`, 'site-functions');
    const { quality, updateUrl } = product as typeof product & { quality?: string; updateUrl?: string };
    const files = await Promise.all([
        packageFile(`${templates}/rpm/code.spec.template`, `SPECS/${name}.spec`, {
            ...desktopValues,
            VERSION: packageJson.version,
            RELEASE: String(linuxPackageRevision),
            ARCHITECTURE: rpmArch,
            LICENSE: product.licenseName,
            QUALITY: quality || '@@QUALITY@@',
            UPDATEURL: updateUrl || '@@UPDATEURL@@',
            DEPENDENCIES: dependencies.join(', '),
            RECOMMENDS: rpmRecommendedDependencies.join(', '),
            STRIP: process.env['STRIP'] ?? '/usr/bin/strip'
        }),
        packageFile(`${templates}/rpm/code.xpm`, `SOURCES/${name}.xpm`)
    ]);
    await pipeline(files, writeFiles(destination));
}

async function buildRpmPackage(rpmArch: string, destination: string) {
    const rpmBuildPath = `${destination}/rpmbuild`;
    const rpmOut = `${rpmBuildPath}/RPMS/${rpmArch}`;
    await $`mkdir -p ${destination}`;
    await $`HOME=${path.resolve(destination)} rpmbuild -bb ${rpmBuildPath}/SPECS/${name}.spec --target=${rpmArch}`;
    await $`cp ${rpmOut}/*.rpm ${destination}/`;
}

const snapArchitectureConfig = {
    x64: { architecture: 'amd64', buildOn: ['amd64'], multiarch: 'x86_64-linux-gnu' },
    arm64: { architecture: 'arm64', buildOn: ['amd64', 'arm64'], multiarch: 'aarch64-linux-gnu' }
};

async function prepareSnapPackage(arch: keyof typeof snapArchitectureConfig, binaryDir: string, destination: string) {
    const { architecture, buildOn, multiarch } = snapArchitectureConfig[arch];
    const desktop = {
        ...desktopValues,
        DESKTOP_NAME: `${name}_${name}`,
        EXEC: `${name} --force-user-env`,
        ICON: `\${SNAP}/meta/gui/${linuxIconName}.png`
    };
    const files = await Promise.all([
        packageFile(`${templates}/code.desktop`, `snap/gui/${name}.desktop`, desktop),
        packageFile(`${templates}/code-url-handler.desktop`, `snap/gui/${name}-url-handler.desktop`, desktop),
        packageFile('src/desktop/resources/linux/code.png', `snap/gui/${linuxIconName}.png`),
        packageFile(`${templates}/snap/snapcraft.yaml`, 'snap/snapcraft.yaml', {
            NAME: name,
            VERSION: getVersion(root)!.slice(0, 8),
            ARCHITECTURE: architecture,
            BUILD_ON: buildOn.join(', '),
            MULTIARCH: multiarch
        }),
        packageFile(`${templates}/snap/electron-launch`, 'electron-launch')
    ]);
    await pipeline(files, writeFiles(destination));
    await installBinaries(binaryDir, destination);
}

export const linuxPackages = Object.keys(architectures).flatMap((arch) => {
    const formats = arch === 'armhf' ? ['deb', 'rpm'] : ['deb', 'rpm', 'snap'];
    return formats.flatMap((format) => ['prepare', 'build'].map((step) => `vscode-linux-${arch}-${step}-${format}`));
});

export async function packageLinux(target: string) {
    if (!linuxPackages.includes(target)) throw new Error(`Unknown Linux target: ${target}`);
    const [, , arch, step, format] = target.split('-');
    const binaryDir = `../VSCode-linux-${arch}`;
    const { deb, rpm } = architectures[arch as keyof typeof architectures];
    if (format === 'deb') {
        const cwd = `.build/linux/deb/${deb}`;
        const folder = `${name}-${deb}`;
        if (step === 'build') return buildDebPackage(cwd, folder);
        await removeOutput(cwd);
        return prepareDebPackage(binaryDir, deb, `${cwd}/${folder}`);
    }
    if (format === 'rpm') {
        const cwd = `.build/linux/rpm/${rpm}`;
        if (step === 'build') return buildRpmPackage(rpm, cwd);
        await removeOutput(cwd);
        return prepareRpmPackage(binaryDir, rpm, `${cwd}/rpmbuild`);
    }
    const cwd = `.build/linux/snap/${arch}`;
    const destination = `${cwd}/${name}-${arch}`;
    await removeOutput(cwd);
    await prepareSnapPackage(arch as keyof typeof snapArchitectureConfig, binaryDir, destination);
    if (step === 'build') await $`snapcraft`.cwd(destination);
}
