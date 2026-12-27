/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { glob, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';

async function editResources(file: string, edit: (resources: NtExecutableResource) => void): Promise<void> {
	const data = await readFile(file);
	// Dependencies can ship ELF and Mach-O prebuilds alongside Windows addons.
	if (file.endsWith('.node') && data.toString('latin1', 0, 2) !== 'MZ') {
		return;
	}
	// Resource edits invalidate the original signature. Generate unsigned files before any signing stage.
	const executable = NtExecutable.from(data, { ignoreCert: true });
	const resources = NtExecutableResource.from(executable);
	edit(resources);
	resources.outputResource(executable);
	await writeFile(file, Buffer.from(executable.generate()));
}

export async function updateExecutableIcon(file: string, iconPath: string): Promise<void> {
	const icons = Data.IconFile.from(await readFile(iconPath)).icons.map(icon => icon.data);
	await editResources(file, ({ entries }) => {
		const [group] = Resource.IconGroupEntry.fromEntries(entries);
		Resource.IconGroupEntry.replaceIconsForResource(entries, group?.id ?? 1, group?.lang ?? 1033, icons);
	});
}

export async function patchWin32Dependencies(cwd: string, desktopAppFolder?: string): Promise<void> {
	const app = path.join(cwd, desktopAppFolder ?? '');
	const { version } = JSON.parse(await readFile(path.join(app, 'package.json'), 'utf8'));
	const { nameLong } = JSON.parse(await readFile(path.join(app, 'product.json'), 'utf8'));
	const patterns = ['**/*.node', '**/rg.exe', '**/tgrep.exe', '**/MicrosoftAuthClientCore.dll'];
	if (desktopAppFolder) {
		patterns.push('**/*explorer_command*.dll');
	}
	const exclude = desktopAppFolder ? ['extensions/node_modules/@parcel/watcher/**'] : [];
	for await (const dependency of glob(patterns, { cwd, exclude })) {
		const basename = path.basename(dependency);
		await editResources(path.join(cwd, dependency), ({ entries }) => {
			const versions = Resource.VersionInfo.fromEntries(entries);
			if (!versions.length) {
				versions.push(Resource.VersionInfo.createEmpty());
			}
			for (const info of versions) {
				const translations = info.getAllLanguagesForStringValues();
				info.setFileVersion(version.split('-')[0], translations[0]?.lang ?? 1033);
				for (const translation of info.getAllLanguagesForStringValues()) {
					info.setStringValues(translation, {
						CompanyName: 'Microsoft Corporation',
						FileDescription: nameLong,
						FileVersion: version,
						InternalName: basename,
						LegalCopyright: 'Copyright (C) 2026 Microsoft. All rights reserved',
						OriginalFilename: basename,
						ProductName: nameLong,
						ProductVersion: version,
					});
				}
				info.outputToResourceEntries(entries);
			}
		});
	}
}
