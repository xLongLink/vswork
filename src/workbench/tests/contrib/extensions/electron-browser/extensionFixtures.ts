/* SPDX-License-Identifier: MIT */

import { platform } from '@vswork/core/common/platform.js';
import { arch } from '@vswork/core/common/process.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import {
    getTargetPlatform,
    IGalleryExtension,
    ILocalExtension
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { getGalleryExtensionId } from '@vswork/platform/extensionManagement/common/extensionManagementUtil.js';
import { ExtensionType, TargetPlatform } from '@vswork/platform/extensions/common/extensions.js';

export function aLocalExtension(
    name = 'someext',
    manifestOverrides: Partial<ILocalExtension['manifest']> = {},
    properties: Partial<ILocalExtension> = {}
): ILocalExtension {
    const manifest = { name, publisher: 'pub', version: '1.0.0', engines: { vscode: '*' }, ...manifestOverrides };
    return {
        manifest,
        type: ExtensionType.User,
        location: URI.file(`pub.${name}`),
        identifier: { id: getGalleryExtensionId(manifest.publisher, manifest.name) },
        isValid: true,
        validations: [],
        isBuiltin: properties.type === ExtensionType.System,
        targetPlatform: TargetPlatform.UNDEFINED,
        isWorkspaceScoped: false,
        isMachineScoped: false,
        isApplicationScoped: false,
        publisherId: null,
        isPreReleaseVersion: false,
        hasPreReleaseVersion: false,
        private: false,
        preRelease: false,
        updated: false,
        pinned: false,
        forceAutoUpdate: false,
        source: 'gallery',
        size: 0,
        ...properties
    };
}

export function installedGalleryExtension(
    gallery: IGalleryExtension,
    contributes?: ILocalExtension['manifest']['contributes']
): ILocalExtension {
    return aLocalExtension(
        gallery.name,
        { publisher: gallery.publisher, version: gallery.version, contributes },
        { identifier: gallery.identifier }
    );
}

export function aGalleryExtension(
    name: string,
    overrides: Omit<Partial<IGalleryExtension>, 'identifier'> & {
        identifier?: ILocalExtension['identifier'];
        uuid?: string;
    } = {},
    properties: Partial<IGalleryExtension['properties']> = {},
    assets: Partial<IGalleryExtension['assets']> = {}
): IGalleryExtension {
    const targetPlatform = getTargetPlatform(platform, arch);
    const publisher = overrides.publisher ?? 'pub';
    return {
        type: 'gallery',
        name,
        publisher,
        version: '1.0.0',
        displayName: name,
        publisherId: publisher,
        publisherDisplayName: publisher,
        description: '',
        installCount: 0,
        rating: 0,
        ratingCount: 0,
        categories: [],
        tags: [],
        releaseDate: 0,
        lastUpdated: 0,
        preview: false,
        private: false,
        hasPreReleaseVersion: false,
        hasReleaseVersion: true,
        allTargetPlatforms: [targetPlatform],
        isSigned: true,
        ...overrides,
        identifier: {
            id: getGalleryExtensionId(publisher, overrides.name ?? name),
            uuid: overrides.identifier?.uuid ?? overrides.uuid ?? generateUuid()
        },
        properties: {
            dependencies: [],
            targetPlatform,
            isPreReleaseVersion: false,
            ...overrides.properties,
            ...properties
        },
        assets: {
            changelog: null,
            download: { uri: '', fallbackUri: '' },
            icon: null,
            license: null,
            manifest: null,
            readme: null,
            repository: null,
            signature: null,
            coreTranslations: [],
            ...overrides.assets,
            ...assets
        }
    };
}
