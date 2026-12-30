/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { KeybindingParser } from '@vswork/core/common/keybindingParser.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { join } from '@vswork/core/common/path.js';
import { OperatingSystem } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { KeybindingResolver } from '@vswork/platform/keybinding/common/keybindingResolver.js';
import {
    IKeybindingItem,
    KeybindingsRegistry,
    KeybindingWeight
} from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { ResolvedKeybindingItem } from '@vswork/platform/keybinding/common/resolvedKeybindingItem.js';
import { IWindowsKeyboardMapping } from '@vswork/platform/keyboardLayout/common/keyboardLayout.js';
import { IKeyboardMapper } from '@vswork/platform/keyboardLayout/common/keyboardMapper.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../common/contributions.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';
import { EN_US_DARWIN_LAYOUT } from '../../../services/keybinding/browser/keyboardLayouts/en.darwin.js';
import { EN_US_LINUX_LAYOUT } from '../../../services/keybinding/browser/keyboardLayouts/en.linux.js';
import { EN_US_WIN_LAYOUT } from '../../../services/keybinding/browser/keyboardLayouts/en.win.js';
import { getAllUnboundCommands } from '../../../services/keybinding/browser/unboundCommands.js';
import { KeybindingIO, OutputBuilder } from '../../../services/keybinding/common/keybindingIO.js';
import { IKeymapInfo, KeymapInfo } from '../../../services/keybinding/common/keymapInfo.js';
import { MacLinuxKeyboardMapper } from '../../../services/keybinding/common/macLinuxKeyboardMapper.js';
import { WindowsKeyboardMapper } from '../../../services/keybinding/common/windowsKeyboardMapper.js';

export class KeybindingsExportContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.keybindingsExport';

    constructor(
        @INativeEnvironmentService
        private readonly nativeEnvironmentService: INativeEnvironmentService,
        @IFileService private readonly fileService: IFileService,
        @INativeHostService private readonly nativeHostService: INativeHostService,
        @IProductService private readonly productService: IProductService,
        @IExtensionService private readonly extensionService: IExtensionService,
        @ILogService private readonly logService: ILogService
    ) {
        super();

        if (this.productService.quality === 'stable') {
            return;
        }

        const outputPath = this.nativeEnvironmentService.exportDefaultKeybindings;
        if (outputPath !== undefined) {
            const defaultPath = join(this.nativeEnvironmentService.appRoot, 'doc');
            void this.extensionService
                .whenInstalledExtensionsRegistered()
                .then(() => {
                    return this.exportDefaultKeybindingsAndQuit(outputPath || defaultPath);
                })
                .catch(async (error) => {
                    this.logService.error(
                        `[${KeybindingsExportContribution.ID}] Failed to register installed extensions before exporting default keybindings`,
                        error
                    );
                    await this.nativeHostService.closeWindow();
                });
        }
    }

    private async exportDefaultKeybindingsAndQuit(outputPath: string): Promise<void> {
        try {
            await this.fileService.createFolder(URI.file(outputPath));

            const platforms: { os: OperatingSystem; filename: string }[] = [
                { os: OperatingSystem.Windows, filename: 'doc.keybindings.win.json' },
                { os: OperatingSystem.Macintosh, filename: 'doc.keybindings.osx.json' },
                { os: OperatingSystem.Linux, filename: 'doc.keybindings.linux.json' }
            ];

            const extensions = this.extensionService.extensions;

            for (const { os, filename } of platforms) {
                const content = KeybindingsExportContribution._getDefaultKeybindingsContentForOS(os, extensions);
                const filePath = join(outputPath, filename);
                await this.fileService.writeFile(URI.file(filePath), VSBuffer.fromString(content));
                this.logService.info(`[${KeybindingsExportContribution.ID}] Wrote ${filePath}`);
            }

            await this.nativeHostService.closeWindow();
        } catch (error) {
            this.logService.error(
                `[${KeybindingsExportContribution.ID}] Failed to generate default keybindings`,
                error
            );
            await this.nativeHostService.closeWindow();
        }
    }

    private static _getDefaultKeybindingsContentForOS(
        os: OperatingSystem,
        extensions: readonly IExtensionDescription[]
    ): string {
        const coreItems = KeybindingsRegistry.getDefaultKeybindingsForOS(os);
        const extensionItems = KeybindingsExportContribution._getExtensionKeybindingsForOS(extensions, os);
        const items = coreItems.concat(extensionItems);
        const mapper = KeybindingsExportContribution._createKeyboardMapperForOS(os);
        const resolved = KeybindingsExportContribution._resolveKeybindingItemsWithMapper(items, mapper);
        const resolver = new KeybindingResolver(resolved, [], () => {});
        const defaultKeybindings = resolver.getDefaultKeybindings();
        const boundCommands = resolver.getDefaultBoundCommands();
        return (
            KeybindingsExportContribution._formatDefaultKeybindings(defaultKeybindings) +
            '\n\n' +
            KeybindingsExportContribution._formatAllCommandsAsComment(boundCommands)
        );
    }

    private static _getExtensionKeybindingsForOS(
        extensions: readonly IExtensionDescription[],
        os: OperatingSystem
    ): IKeybindingItem[] {
        const result: IKeybindingItem[] = [];
        for (const ext of extensions) {
            if (!ext.isBuiltin) {
                continue;
            }
            const keybindings = ext.contributes?.keybindings;
            if (!keybindings) {
                continue;
            }
            const bindings = Array.isArray(keybindings) ? keybindings : [keybindings];
            for (let i = 0; i < bindings.length; i++) {
                const binding = bindings[i];
                const keyStr = KeybindingsExportContribution._bindToOS(
                    binding.key,
                    binding.mac,
                    binding.linux,
                    binding.win,
                    os
                );
                if (!keyStr) {
                    continue;
                }
                const keybinding = KeybindingParser.parseKeybinding(keyStr);
                if (!keybinding) {
                    continue;
                }
                const commandAction = MenuRegistry.getCommand(binding.command);
                const precondition = commandAction?.precondition;
                let when = binding.when ? ContextKeyExpr.deserialize(binding.when) : undefined;
                if (when && precondition) {
                    when = ContextKeyExpr.and(precondition, when) ?? undefined;
                } else if (precondition) {
                    when = precondition;
                }
                result.push({
                    keybinding,
                    command: binding.command,
                    commandArgs: undefined,
                    when: when ?? null,
                    weight1: KeybindingWeight.BuiltinExtension + i,
                    weight2: 0,
                    extensionId: ext.identifier.value,
                    isBuiltinExtension: true
                });
            }
        }
        return result;
    }

    private static _bindToOS(
        key: string | undefined,
        mac: string | undefined,
        linux: string | undefined,
        win: string | undefined,
        os: OperatingSystem
    ): string | undefined {
        if (os === OperatingSystem.Windows && win) {
            return win;
        }
        if (os === OperatingSystem.Macintosh && mac) {
            return mac;
        }
        if (os === OperatingSystem.Linux && linux) {
            return linux;
        }
        return key;
    }

    private static _createKeyboardMapperForOS(os: OperatingSystem): IKeyboardMapper {
        const layoutMap: Record<OperatingSystem, IKeymapInfo> = {
            [OperatingSystem.Windows]: EN_US_WIN_LAYOUT,
            [OperatingSystem.Macintosh]: EN_US_DARWIN_LAYOUT,
            [OperatingSystem.Linux]: EN_US_LINUX_LAYOUT
        };
        const layout = layoutMap[os];
        const keymapInfo = new KeymapInfo(layout.layout, layout.secondaryLayouts, layout.mapping);
        switch (os) {
            case OperatingSystem.Windows:
                return new WindowsKeyboardMapper(true, <IWindowsKeyboardMapping>keymapInfo.mapping, false);
            case OperatingSystem.Macintosh:
                return new MacLinuxKeyboardMapper(true, keymapInfo.mapping, false, OperatingSystem.Macintosh);
            case OperatingSystem.Linux:
                return new MacLinuxKeyboardMapper(true, keymapInfo.mapping, false, OperatingSystem.Linux);
        }
    }

    private static _resolveKeybindingItemsWithMapper(
        items: IKeybindingItem[],
        mapper: IKeyboardMapper
    ): ResolvedKeybindingItem[] {
        const result: ResolvedKeybindingItem[] = [];
        for (const item of items) {
            const when = item.when || undefined;
            const keybinding = item.keybinding;
            if (!keybinding) {
                result.push(
                    new ResolvedKeybindingItem(
                        undefined,
                        item.command,
                        item.commandArgs,
                        when,
                        true,
                        item.extensionId,
                        item.isBuiltinExtension
                    )
                );
            } else {
                const resolvedKeybindings = mapper.resolveKeybinding(keybinding);
                for (let i = resolvedKeybindings.length - 1; i >= 0; i--) {
                    result.push(
                        new ResolvedKeybindingItem(
                            resolvedKeybindings[i],
                            item.command,
                            item.commandArgs,
                            when,
                            true,
                            item.extensionId,
                            item.isBuiltinExtension
                        )
                    );
                }
            }
        }
        return result;
    }

    private static _formatDefaultKeybindings(defaultKeybindings: readonly ResolvedKeybindingItem[]): string {
        const out = new OutputBuilder();
        out.writeLine('[');
        const lastIndex = defaultKeybindings.length - 1;
        defaultKeybindings.forEach((k, index) => {
            KeybindingIO.writeKeybindingItem(out, k);
            if (index !== lastIndex) {
                out.writeLine(',');
            } else {
                out.writeLine();
            }
        });
        out.writeLine(']');
        return out.toString();
    }

    private static _formatAllCommandsAsComment(boundCommands: Map<string, boolean>): string {
        const unboundCommands = getAllUnboundCommands(boundCommands);
        const pretty = unboundCommands.sort().join('\n// - ');
        return '// Here are other available commands: ' + '\n// - ' + pretty;
    }
}

registerWorkbenchContribution2(
    KeybindingsExportContribution.ID,
    KeybindingsExportContribution,
    WorkbenchPhase.Eventually
);
