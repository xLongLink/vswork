/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFileSync, writeFileSync } from 'fs';
import { EOL } from 'os';
import { format } from 'util';

export interface Logger {
    log(message: string, ...args: unknown[]): void;
}

export class ConsoleLogger implements Logger {
    log(message: string, ...args: unknown[]): void {
        console.log('**', message, ...args);
    }
}

export class FileLogger implements Logger {
    constructor(private path: string) {
        writeFileSync(path, '');
    }

    log(message: string, ...args: unknown[]): void {
        const date = new Date().toISOString();
        appendFileSync(this.path, `[${date}] ${format(message, ...args)}${EOL}`);
    }
}

export class MultiLogger implements Logger {
    constructor(private loggers: Logger[]) {}

    log(message: string, ...args: unknown[]): void {
        for (const logger of this.loggers) {
            logger.log(message, ...args);
        }
    }
}

export async function measureAndLog<T>(promiseFactory: () => Promise<T>, name: string, logger: Logger): Promise<T> {
    const now = Date.now();

    logger.log(`Starting operation '${name}'...`);

    let res: T;
    try {
        res = await promiseFactory();
    } catch (error) {
        logger.log(`Finished operation '${name}' with error ${String(error)} after ${Date.now() - now}ms`);
        throw error;
    }

    logger.log(`Finished operation '${name}' successfully after ${Date.now() - now}ms`);

    return res;
}
