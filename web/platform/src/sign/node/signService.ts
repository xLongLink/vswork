/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AbstractSignService, IVsdaValidator } from '../common/abstractSignService.js';
import { ISignService } from '../common/sign.js';

interface VsdaModule {
    signer: new () => { sign(arg: string): string };
    validator: new () => IVsdaValidator;
}

export class SignService extends AbstractSignService implements ISignService {
    protected override getValidator(): Promise<IVsdaValidator> {
        return this.vsda().then((vsda) => new vsda.validator());
    }
    protected override signValue(arg: string): Promise<string> {
        return this.vsda().then((vsda) => new vsda.signer().sign(arg));
    }

    private async vsda(): Promise<VsdaModule> {
        const mod = 'vsda';
        const module: unknown = await import(mod);
        if (!module || typeof module !== 'object' || !('default' in module)) {
            throw new Error('Missing vsda module export');
        }
        const api = module.default;
        if (
            !api ||
            typeof api !== 'object' ||
            !('validator' in api) ||
            typeof api.validator !== 'function' ||
            !('signer' in api) ||
            typeof api.signer !== 'function'
        ) {
            throw new Error('Invalid vsda module export');
        }
        return api as VsdaModule;
    }
}
