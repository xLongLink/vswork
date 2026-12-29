/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cancelOnDispose } from '@vswork/core/common/cancellation.js';
import { isCancellationError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { autorun, IObservable, observableSignalFromEvent, observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IStorageService, StorageScope } from '@vswork/platform/storage/common/storage.js';

import { getChatSessionType } from '../../common/model/chatUri.js';
import { ICustomizationMigrationService } from '../../common/promptSyntax/service/customizationMigrationService.js';
import { getCustomizationMigrationCategory, homepageMigrationCategories } from './customizationMigrationCategories.js';
import {
    CUSTOMIZATION_MIGRATION_IGNORED_GROUPS_STORAGE_KEY,
    getIgnoredCustomizationMigrationGroups
} from './customizationMigrationIgnoredGroups.js';

interface ICustomizationMigrationContext {
    readonly sessionResource: URI;
    readonly projectRoot: URI | undefined;
}

export class CustomizationMigrationState extends Disposable {
    private readonly availableValue = observableValue(this, false);
    readonly available: IObservable<boolean> = this.availableValue;

    constructor(
        context: IObservable<ICustomizationMigrationContext | undefined>,
        @ICustomizationMigrationService
        migrationService: ICustomizationMigrationService,
        @IConfigurationService configurationService: IConfigurationService,
        @IStorageService storageService: IStorageService,
        @ILogService logService: ILogService
    ) {
        super();
        const categories = homepageMigrationCategories.map(getCustomizationMigrationCategory);
        const configurationChanged = observableSignalFromEvent(
            this,
            Event.filter(configurationService.onDidChangeConfiguration, (event) =>
                categories.some((category) => event.affectsConfiguration(category.enablementSetting))
            )
        );
        const customizationsChanged = observableSignalFromEvent(this, migrationService.onDidChangeCustomizations);
        const ignoredGroupsChanged = observableSignalFromEvent(
            this,
            Event.filter(
                storageService.onDidChangeValue(StorageScope.PROFILE, undefined, this._store),
                (event) => event.key === CUSTOMIZATION_MIGRATION_IGNORED_GROUPS_STORAGE_KEY
            )
        );
        this._register(
            autorun((reader) => {
                const current = context.read(reader);
                configurationChanged.read(reader);
                customizationsChanged.read(reader);
                ignoredGroupsChanged.read(reader);
                if (!current) {
                    this.availableValue.set(false, undefined);
                    return;
                }
                const ignored = getIgnoredCustomizationMigrationGroups(
                    storageService,
                    getChatSessionType(current.sessionResource),
                    current.projectRoot
                );
                const token = cancelOnDispose(reader.store);
                void migrationService.computeMigrationHint(current.sessionResource, token, ignored).then(
                    (hint) => {
                        if (!token.isCancellationRequested) {
                            this.availableValue.set(hint !== undefined, undefined);
                        }
                    },
                    (error) => {
                        if (!isCancellationError(error)) {
                            logService.error('Failed to check customization migrations', error);
                        }
                        if (!token.isCancellationRequested) {
                            this.availableValue.set(false, undefined);
                        }
                    }
                );
            })
        );
    }
}
