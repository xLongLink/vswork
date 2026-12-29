/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';

import { Color } from '@vswork/core/common/color.js';
import { FileAccess } from '@vswork/core/common/network.js';
import { join } from '@vswork/core/common/path.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IExtensionResourceLoaderService } from '@vswork/platform/extensionResourceLoader/common/extensionResourceLoader.js';
import { contrastBorder, editorBackground } from '@vswork/platform/theme/common/colorRegistry.js';
import { isHighContrast, ThemeTypeSelector } from '@vswork/platform/theme/common/theme.js';
import { EDITOR_GROUP_HEADER_TABS_BORDER, TAB_BORDER } from '@vswork/workbench/common/theme.js';
import {
    activeSessionViewBackground,
    agentsBottomPanelBorder,
    agentsCardBorder,
    agentsDetailBackground,
    agentsPanelBackground,
    agentsPanelBorder,
    inactiveSessionViewBackground
} from '@vswork/workbench/contrib/sessions/common/theme.js';
import { ColorThemeData } from '@vswork/workbench/services/themes/common/colorThemeData.js';
import { ExtensionData, IThemeExtensionPoint } from '@vswork/workbench/services/themes/common/workbenchThemeService.js';

interface IBuiltinThemeManifest {
    readonly name: string;
    readonly publisher: string;
    readonly contributes?: { readonly themes?: readonly Omit<IThemeExtensionPoint, '_watch'>[] };
}
function isThemeManifest(value: unknown): value is IBuiltinThemeManifest {
    if (
        !value ||
        typeof value !== 'object' ||
        !('name' in value) ||
        typeof value.name !== 'string' ||
        !('publisher' in value) ||
        typeof value.publisher !== 'string'
    ) {
        return false;
    }
    if (!('contributes' in value)) return true;
    const { contributes } = value;
    if (!contributes || typeof contributes !== 'object') return false;
    if (!('themes' in contributes)) return true;
    return (
        Array.isArray(contributes.themes) &&
        contributes.themes.every(
            (theme: unknown) =>
                theme &&
                typeof theme === 'object' &&
                'id' in theme &&
                typeof theme.id === 'string' &&
                'path' in theme &&
                typeof theme.path === 'string' &&
                (!('label' in theme) || typeof theme.label === 'string') &&
                (!('description' in theme) || typeof theme.description === 'string') &&
                (!('uiTheme' in theme) || Object.values(ThemeTypeSelector).some((type) => theme.uiTheme === type))
        )
    );
}

suite('Sessions - Built-in theme borders', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('every built-in theme gives Agents panels and connected frames visible borders', async () => {
        const extensionsPath = join(FileAccess.asFileUri('').fsPath, '..', 'src', 'extensions');
        const extensions = (await fs.readdir(extensionsPath, { withFileTypes: true }))
            .filter((entry) => entry.isDirectory() && entry.name.startsWith('theme-'))
            .sort((a, b) => a.name.localeCompare(b.name));
        const loader = new (class extends mock<IExtensionResourceLoaderService>() {
            override readExtensionResource(uri: URI): Promise<string> {
                return fs.readFile(uri.fsPath, 'utf8');
            }
        })();
        const invisibleBorders: { theme: string; border: string; background: string }[] = [];
        let themesChecked = 0;

        for (const extension of extensions) {
            const extensionPath = join(extensionsPath, extension.name);
            const manifest: unknown = JSON.parse(await fs.readFile(join(extensionPath, 'package.json'), 'utf8'));
            assert.ok(isThemeManifest(manifest), extension.name);
            for (const contribution of manifest.contributes?.themes ?? []) {
                const theme = ColorThemeData.fromExtensionTheme(
                    { ...contribution, _watch: false },
                    URI.file(join(extensionPath, contribution.path)),
                    ExtensionData.fromName(manifest.publisher, manifest.name, true)
                );
                await theme.ensureLoaded(loader);
                themesChecked++;

                const checkBorder = (id: string, border: Color | undefined, backgroundId: string) => {
                    const background = theme.getColor(backgroundId);
                    if (!border || !background || border.makeOpaque(background).equals(background)) {
                        invisibleBorders.push({ theme: contribution.id, border: id, background: backgroundId });
                    }
                };

                for (const border of [agentsPanelBorder, agentsCardBorder, agentsBottomPanelBorder]) {
                    for (const background of [
                        agentsPanelBackground,
                        agentsDetailBackground,
                        activeSessionViewBackground,
                        inactiveSessionViewBackground
                    ]) {
                        checkBorder(border, theme.getColor(border), background);
                    }
                }

                const connectedBorder = isHighContrast(theme.type)
                    ? theme.getColor(contrastBorder)
                    : (theme.getColor(EDITOR_GROUP_HEADER_TABS_BORDER) ?? theme.getColor(TAB_BORDER));
                for (const background of [
                    editorBackground,
                    activeSessionViewBackground,
                    inactiveSessionViewBackground
                ]) {
                    checkBorder('connected tabs', connectedBorder, background);
                }
            }
        }

        assert.ok(themesChecked > 0, 'No built-in color themes were found');
        assert.deepStrictEqual(invisibleBorders, []);
    });
});
