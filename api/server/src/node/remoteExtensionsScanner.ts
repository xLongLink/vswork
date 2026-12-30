/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as performance from '@vswork/core/common/performance.js';
import * as platform from '@vswork/core/common/platform.js';
import { IURITransformer, transformOutgoingURIs } from '@vswork/core/common/uriIpc.js';
import { IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import {
    ContextKeyDefinedExpr,
    ContextKeyEqualsExpr,
    ContextKeyExpr,
    ContextKeyExpression,
    ContextKeyGreaterEqualsExpr,
    ContextKeyGreaterExpr,
    ContextKeyInExpr,
    ContextKeyNotEqualsExpr,
    ContextKeyNotExpr,
    ContextKeyNotInExpr,
    ContextKeyRegexExpr,
    ContextKeySmallerEqualsExpr,
    ContextKeySmallerExpr,
    ContextKeyValue,
    IContextKeyExprMapper
} from '@vswork/platform/contextkey/common/contextkey.js';
import {
    IExtensionsScannerService,
    toExtensionDescription
} from '@vswork/platform/extensionManagement/common/extensionsScannerService.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { RemoteAgentConnectionContext } from '@vswork/platform/remote/common/remoteAgentEnvironment.js';
import { IRemoteExtensionsScannerService } from '@vswork/platform/remote/common/remoteExtensionsScanner.js';
export class RemoteExtensionsScannerService implements IRemoteExtensionsScannerService {
    readonly _serviceBrand: undefined;

    constructor(
        private readonly _extensionsScannerService: IExtensionsScannerService,
        private readonly _logService: ILogService
    ) {}

    async scanExtensions(language?: string): Promise<IExtensionDescription[]> {
        performance.mark('code/server/willScanExtensions');
        this._logService.trace(`Scanning extensions using UI language: ${language}`);

        const scanned = await this._extensionsScannerService.scanSystemExtensions({
            language: language ?? platform.language
        });
        const extensions = scanned.map((extension) => toExtensionDescription(extension, false));
        this._logService.trace('Scanned Extensions', extensions);
        this._massageWhenConditions(extensions);

        performance.mark('code/server/didScanExtensions');
        return extensions;
    }

    private _massageWhenConditions(extensions: IExtensionDescription[]): void {
        // Massage "when" conditions which mention `resourceScheme`

        interface WhenUser {
            when?: string;
        }

        interface LocWhenUser {
            [loc: string]: WhenUser[];
        }

        const _mapResourceSchemeValue = (value: string): string => {
            return value.replace(/file/g, 'vscode-remote');
        };

        const _mapResourceRegExpValue = (value: RegExp): RegExp => {
            let flags = '';
            flags += value.global ? 'g' : '';
            flags += value.ignoreCase ? 'i' : '';
            flags += value.multiline ? 'm' : '';
            return new RegExp(_mapResourceSchemeValue(value.source), flags);
        };

        const _exprKeyMapper = new (class implements IContextKeyExprMapper {
            mapDefined(key: string): ContextKeyExpression {
                return ContextKeyDefinedExpr.create(key);
            }
            mapNot(key: string): ContextKeyExpression {
                return ContextKeyNotExpr.create(key);
            }
            mapEquals(key: string, value: ContextKeyValue): ContextKeyExpression {
                if (key === 'resourceScheme' && typeof value === 'string') {
                    return ContextKeyEqualsExpr.create(key, _mapResourceSchemeValue(value));
                } else {
                    return ContextKeyEqualsExpr.create(key, value);
                }
            }
            mapNotEquals(key: string, value: ContextKeyValue): ContextKeyExpression {
                if (key === 'resourceScheme' && typeof value === 'string') {
                    return ContextKeyNotEqualsExpr.create(key, _mapResourceSchemeValue(value));
                } else {
                    return ContextKeyNotEqualsExpr.create(key, value);
                }
            }
            mapGreater(key: string, value: ContextKeyValue): ContextKeyExpression {
                return ContextKeyGreaterExpr.create(key, value);
            }
            mapGreaterEquals(key: string, value: ContextKeyValue): ContextKeyExpression {
                return ContextKeyGreaterEqualsExpr.create(key, value);
            }
            mapSmaller(key: string, value: ContextKeyValue): ContextKeyExpression {
                return ContextKeySmallerExpr.create(key, value);
            }
            mapSmallerEquals(key: string, value: ContextKeyValue): ContextKeyExpression {
                return ContextKeySmallerEqualsExpr.create(key, value);
            }
            mapRegex(key: string, regexp: RegExp | null): ContextKeyRegexExpr {
                if (key === 'resourceScheme' && regexp) {
                    return ContextKeyRegexExpr.create(key, _mapResourceRegExpValue(regexp));
                } else {
                    return ContextKeyRegexExpr.create(key, regexp);
                }
            }
            mapIn(key: string, valueKey: string): ContextKeyInExpr {
                return ContextKeyInExpr.create(key, valueKey);
            }
            mapNotIn(key: string, valueKey: string): ContextKeyNotInExpr {
                return ContextKeyNotInExpr.create(key, valueKey);
            }
        })();

        const _massageWhenUser = (element: WhenUser) => {
            if (!element || !element.when || !/resourceScheme/.test(element.when)) {
                return;
            }

            const expr = ContextKeyExpr.deserialize(element.when);
            if (!expr) {
                return;
            }

            const massaged = expr.map(_exprKeyMapper);
            element.when = massaged.serialize();
        };

        const _massageWhenUserArr = (elements: WhenUser[] | WhenUser) => {
            if (Array.isArray(elements)) {
                for (const element of elements) {
                    _massageWhenUser(element);
                }
            } else {
                _massageWhenUser(elements);
            }
        };

        const _massageLocWhenUser = (target: LocWhenUser) => {
            for (const loc in target) {
                _massageWhenUserArr(target[loc]);
            }
        };

        extensions.forEach((extension) => {
            if (extension.contributes) {
                if (extension.contributes.menus) {
                    _massageLocWhenUser(extension.contributes.menus);
                }
                if (extension.contributes.keybindings) {
                    _massageWhenUserArr(extension.contributes.keybindings);
                }
                if (extension.contributes.views) {
                    _massageLocWhenUser(<LocWhenUser>extension.contributes.views);
                }
            }
        });
    }
}

export class RemoteExtensionsScannerChannel implements IServerChannel<RemoteAgentConnectionContext> {
    constructor(
        private service: RemoteExtensionsScannerService,
        private getUriTransformer: (requestContext: RemoteAgentConnectionContext) => IURITransformer
    ) {}

    listen(): never {
        throw new Error('Invalid listen');
    }

    call<T>(context: RemoteAgentConnectionContext, command: string, args?: unknown): Promise<T>;
    async call(context: RemoteAgentConnectionContext, command: string, args?: unknown): Promise<unknown> {
        const uriTransformer = this.getUriTransformer(context);
        switch (command) {
            case 'scanExtensions': {
                const extensions = await this.service.scanExtensions(
                    Array.isArray(args) && typeof args[0] === 'string' ? args[0] : undefined
                );
                return extensions.map((extension) => transformOutgoingURIs(extension, uriTransformer));
            }
        }
        throw new Error('Invalid call');
    }
}
