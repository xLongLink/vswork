/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const enum Kind {
    /** The server is trusted */
    Trusted,
    /** The server is trusted as long as its nonce matches */
    TrustedOnNonce,
    /** The server trust was denied. */
    Untrusted,
    /** The server is not yet trusted or untrusted. */
    Unknown
}
