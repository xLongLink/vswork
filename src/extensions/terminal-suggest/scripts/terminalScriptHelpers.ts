/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { exec } from 'child_process';
import { platform } from 'os';
import { promisify, stripVTControlCharacters } from 'util';

export const execAsync = promisify(exec);

/**
 * Cleans up text from terminal control sequences and formatting artifacts
 */
export function cleanupText(text: string): string {
    let cleanedText = '';
    for (const char of stripVTControlCharacters(text)) {
        if (char === '\b' && cleanedText && !cleanedText.endsWith('\n')) {
            cleanedText = cleanedText.slice(0, -1);
        } else {
            cleanedText += char;
        }
    }

    // Remove underscores that are used for formatting in some fish help output
    cleanedText = cleanedText.replace(/_\b/g, '');

    return cleanedText;
}

/**
 * Copyright notice for generated files
 */
export const copyright = `/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/`;

/**
 * Checks if the script is running on Windows and exits if so
 */
export function checkWindows(): void {
    if (platform() === 'win32') {
        console.error('\x1b[31mThis command is not supported on Windows\x1b[0m');
        process.exit(1);
    }
}
