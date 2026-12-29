/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** A folder on the machine of a VS Code remote, as opened by an editor window. */
export interface IRemoteWorkspaceFolder {
    /** VS Code remote authority naming the machine, e.g. `ssh-remote+host`, `wsl+Ubuntu` or `tunnel+name`. */
    readonly remoteAuthority: string;
    /** The folder's path on that machine, in URI path form. */
    readonly path: string;
}
