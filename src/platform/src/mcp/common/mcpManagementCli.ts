/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ILogger } from '../../log/common/log.js';
import { IMcpManagementService } from './mcpManagement.js';
import { IMcpServerConfiguration, IMcpServerVariable } from './mcpPlatformTypes.js';

type ValidatedConfig = { name: string; config: IMcpServerConfiguration; inputs?: IMcpServerVariable[] };

export class McpManagementCli {
    constructor(
        private readonly _logger: ILogger,
        @IMcpManagementService
        private readonly _mcpManagementService: IMcpManagementService
    ) {}

    async addMcpDefinitions(definitions: string[]) {
        const configs = definitions.map((config) => this.validateConfiguration(config));
        await this.updateMcpInResource(configs);
        this._logger.info(`Added MCP servers: ${configs.map((c) => c.name).join(', ')}`);
    }

    private async updateMcpInResource(configs: ValidatedConfig[]) {
        await Promise.all(
            configs.map(({ name, config, inputs }) => this._mcpManagementService.install({ name, config, inputs }))
        );
    }

    private validateConfiguration(config: string): ValidatedConfig {
        let parsed: unknown;
        try {
            parsed = JSON.parse(config);
        } catch (e) {
            throw new InvalidMcpOperationError(`Invalid JSON '${config}': ${e}`);
        }

        if (
            !parsed ||
            typeof parsed !== 'object' ||
            !('name' in parsed) ||
            typeof parsed.name !== 'string' ||
            !parsed.name
        ) {
            throw new InvalidMcpOperationError(`Missing name property in ${config}`);
        }

        if (
            !('command' in parsed && typeof parsed.command === 'string') &&
            !('url' in parsed && typeof parsed.url === 'string')
        ) {
            throw new InvalidMcpOperationError(`Missing command or URL property in ${config}`);
        }

        const { name, inputs, ...rest } = parsed as IMcpServerConfiguration & {
            name: string;
            inputs?: IMcpServerVariable[];
        };
        return { name, inputs, config: rest };
    }
}

class InvalidMcpOperationError extends Error {
    constructor(message: string) {
        super(message);
        this.stack = message;
    }
}
