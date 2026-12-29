/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { afterEach, beforeEach, suite, test } from 'node:test';
import { tmpdir } from 'os';
import { dirname, join } from 'path';

import {
    checkLayers,
    createRuleMatcher,
    type ILayerViolation,
    type IRule
} from '../../../build/config/checker/layersChecker.ts';

suite('layersChecker', () => {
    let rootPath: string;
    let tsconfigPath: string;

    const rules: IRule[] = [
        { target: '**/test/**', skip: true },
        { target: '**/browser/**', disallowedTypes: ['ForbiddenService'] }
    ];

    beforeEach(() => {
        rootPath = realpathSync(mkdtempSync(join(tmpdir(), '.layers-checker-')));
        tsconfigPath = join(rootPath, 'tsconfig.json');
        writeFileSync(
            tsconfigPath,
            JSON.stringify({
                compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext', noEmit: true, skipLibCheck: true },
                include: ['**/*.ts']
            })
        );
    });

    afterEach(() => {
        rmSync(rootPath, { recursive: true, force: true });
    });

    test('ignores hidden paths inside the project but not a hidden project root', () => {
        const getRule = createRuleMatcher(rootPath, rules);
        assert.strictEqual(getRule(join(rootPath, 'vs', 'feature', 'browser', 'feature.ts')), rules[1]);
        assert.strictEqual(getRule(join(rootPath, 'vs', '.cache', 'browser', 'feature.ts')), undefined);
        assert.strictEqual(getRule(join(rootPath, 'vs', 'feature', 'browser', '.hidden.ts')), undefined);
    });

    test('ignores skipped files', async () => {
        writeForbiddenService();
        writeSource(
            'vs/feature/browser/test/feature.test.ts',
            `
			import { ForbiddenService } from '../../../platform/common/service.js';
			export const service: ForbiddenService | undefined = undefined;
		`
        );

        assert.deepStrictEqual(await getViolations(), []);
    });

    test('detects aliased forbidden types', async () => {
        writeForbiddenService();
        writeSource(
            'vs/feature/browser/feature.ts',
            `
			import { ForbiddenService as Service } from '../../platform/common/service.js';
			export const service: Service | undefined = undefined;
		`
        );

        assert.deepStrictEqual(await getViolations(), [
            { type: 'ForbiddenService', fileName: 'vs/feature/browser/feature.ts', line: 2, character: 13 },
            { type: 'ForbiddenService', fileName: 'vs/feature/browser/feature.ts', line: 2, character: 33 },
            { type: 'ForbiddenService', fileName: 'vs/feature/browser/feature.ts', line: 3, character: 26 }
        ]);
    });

    test('detects members of inferred forbidden types', async () => {
        writeForbiddenService();
        writeSource(
            'vs/feature/browser/feature.ts',
            `
			import { getService } from '../../platform/common/service.js';
			getService().run();
		`
        );

        assert.deepStrictEqual(await getViolations(), [
            { type: 'ForbiddenService', fileName: 'vs/feature/browser/feature.ts', line: 3, character: 17 }
        ]);
    });

    function writeForbiddenService(): void {
        writeSource(
            'vs/platform/common/service.ts',
            `
			export interface ForbiddenService { run(): void }
			export declare function getService(): ForbiddenService;
		`
        );
    }

    function writeSource(relativePath: string, contents: string): string {
        const fileName = join(rootPath, relativePath);
        mkdirSync(dirname(fileName), { recursive: true });
        writeFileSync(fileName, contents);
        return fileName;
    }

    async function getViolations(): Promise<Pick<ILayerViolation, 'type' | 'fileName' | 'line' | 'character'>[]> {
        const violations = await checkLayers(tsconfigPath, rules);
        return violations
            .map((violation) => ({
                type: violation.type,
                fileName: violation.fileName.slice(rootPath.length + 1).replaceAll('\\', '/'),
                line: violation.line,
                character: violation.character
            }))
            .sort((a, b) => a.line - b.line || a.character - b.character);
    }
});
