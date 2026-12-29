/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { dirname } from 'path';

import ts from 'typescript';

export function readTsConfig(configFilePath: string, overrides: ts.CompilerOptions = {}): ts.ParsedCommandLine {
    const parsed = ts.readConfigFile(configFilePath, (file) => ts.sys.readFile(file));
    if (parsed.error) {
        throw new Error(
            `Cannot read ${configFilePath}. TS error: ${ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n')}`
        );
    }

    const cmdLine = ts.parseJsonConfigFileContent(parsed.config, ts.sys, dirname(configFilePath), overrides);
    if (cmdLine.errors.length > 0) {
        throw new Error(
            `Cannot read ${configFilePath}. TS errors: ${cmdLine.errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, '\n')).join('\n')}`
        );
    }
    return cmdLine;
}
