import TelemetryReporter from '@vscode/extension-telemetry';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as vscode from 'vscode';

import CodeLensProvider from './codelensProvider';
import CommandHandler from './commandHandler';
import ContentProvider from './contentProvider';
import DocumentTracker from './documentTracker';
import * as interfaces from './interfaces';
import Decorator from './mergeDecorator';

const ConfigurationSectionName = 'merge-conflict';

export default class ServiceWrapper implements vscode.Disposable {
    private services: (vscode.Disposable & {
        begin?(configuration: interfaces.IExtensionConfiguration): void;
        configurationUpdated?(configuration: interfaces.IExtensionConfiguration): void;
    })[] = [];
    private telemetryReporter: TelemetryReporter;

    constructor(private context: vscode.ExtensionContext) {
        const { aiKey } = context.extension.packageJSON as { aiKey: string };
        this.telemetryReporter = new TelemetryReporter(aiKey);
        context.subscriptions.push(this.telemetryReporter);
    }

    begin() {
        const configuration = this.createExtensionConfiguration();
        const documentTracker = new DocumentTracker(this.telemetryReporter);

        this.services.push(
            documentTracker,
            new CommandHandler(documentTracker),
            new CodeLensProvider(documentTracker),
            new ContentProvider(this.context),
            new Decorator(this.context, documentTracker)
        );

        for (const service of this.services) {
            service.begin?.(configuration);
        }

        vscode.workspace.onDidChangeConfiguration(() => {
            const updated = this.createExtensionConfiguration();
            for (const service of this.services) {
                service.configurationUpdated?.(updated);
            }
        });
    }

    createExtensionConfiguration(): interfaces.IExtensionConfiguration {
        const workspaceConfiguration = vscode.workspace.getConfiguration(ConfigurationSectionName);
        const codeLensEnabled: boolean = workspaceConfiguration.get('codeLens.enabled', true);
        const decoratorsEnabled: boolean = workspaceConfiguration.get('decorators.enabled', true);

        return {
            enableCodeLens: codeLensEnabled,
            enableDecorations: decoratorsEnabled,
            enableEditorOverview: decoratorsEnabled
        };
    }

    dispose() {
        for (const service of this.services) {
            service.dispose();
        }
        this.services = [];
    }
}
