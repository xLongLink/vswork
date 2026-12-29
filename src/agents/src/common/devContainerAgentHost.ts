/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Container engine that runs a Dev Container: Docker, WSL containers (`wslc.exe`) on Windows, or Apple's containerization
 * (Apple's `container` CLI) on macOS, which runs through the Docker CLI wrapper in `node/containerWrapper`.
 */
export type DevContainerEngine = 'docker' | 'wslc' | 'appleContainer';

/**
 * A folder's Dev Container on a container engine, such as one the Dev Containers extension opened for an editor window.
 * Only containers that a connection with the folder's path reuses are listed: their id labels are the defaults for the
 * folder and its default configuration file. A folder with containers in several engines is listed once.
 */
export interface IDevContainerHostFolderContainer {
    /** The folder's `file` URI on the host, as the host creates it from the folder's path. */
    readonly folder: string;
    /** Whether a container of the folder is running, rather than created, paused, or stopped. */
    readonly running: boolean;
    /**
     * The engine of the folder's running or stopped container.
     * Docker when omitted, as by older hosts, which list only Docker's containers.
     */
    readonly engine?: DevContainerEngine;
}
