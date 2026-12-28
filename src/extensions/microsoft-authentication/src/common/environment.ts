/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface Environment {
  readonly name: string;
  readonly activeDirectoryEndpointUrl: string;
}

export const azureCloud: Environment = {
  name: "AzureCloud",
  activeDirectoryEndpointUrl: "https://login.microsoftonline.com/",
};

// The names also identify existing secret storage entries.
export const environments: ReadonlyMap<string, Environment> = new Map([
  ["AzureCloud", azureCloud],
  [
    "ChinaCloud",
    {
      name: "AzureChinaCloud",
      activeDirectoryEndpointUrl: "https://login.chinacloudapi.cn/",
    },
  ],
  [
    "USGovernment",
    {
      name: "AzureUSGovernment",
      activeDirectoryEndpointUrl: "https://login.microsoftonline.us/",
    },
  ],
  [
    "GermanCloud",
    {
      name: "AzureGermanCloud",
      activeDirectoryEndpointUrl: "https://login.microsoftonline.de/",
    },
  ],
]);

export function parseCustomEnvironment(
  value: Record<string, unknown>,
): Environment {
  function required(key: string): string {
    const field = value[key];
    if (typeof field !== "string" || !field) {
      throw new Error(
        `Please provide "${key}" for the environment and it must be of type "string".`,
      );
    }
    return field;
  }
  const name = required("name");
  required("portalUrl");
  required("managementEndpointUrl");
  required("resourceManagerEndpointUrl");
  const activeDirectoryEndpointUrl = required("activeDirectoryEndpointUrl");
  required("activeDirectoryResourceId");
  return { name, activeDirectoryEndpointUrl };
}
