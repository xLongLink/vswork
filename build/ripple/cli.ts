/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const usage = `usage: ripple <command> --config FILE [--repo PATH] [options]

	stats [--rev REV]: graph statistics of a commit
	affected --base REV [--head REV]: the test files a change can affect
	analyze --file PATH: analysis summary of one module
	plan --base REV [--head REV] [--out-dir DIR]: the unit test files to run for a change
	blame --test PATH --since REV [--until REV]: the commits in a range that can affect a test
	why --test PATH --base REV [--head REV]: how a change reaches a test that it selects
	replay --since DATE [--until REV] [--out FILE] [--hubs 1]: selection statistics over first-parent history`;

const names = new Set([
  "config",
  "repo",
  "rev",
  "base",
  "head",
  "file",
  "out-dir",
  "test",
  "since",
  "until",
  "out",
  "hubs",
]);

export function dispatch([command, ...args]: string[]) {
  const options = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    if (!flag.startsWith("--")) {
      throw new Error(`unexpected argument '${flag}'\n\n${usage}`);
    }
    const name = flag.slice(2);
    if (!names.has(name)) {
      throw new Error(`unknown option '${flag}'\n\n${usage}`);
    }
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`${flag} needs a value\n\n${usage}`);
    }
    if (!options.has(name)) {
      options.set(name, value);
    }
  }

  const required = (name: string) => {
    const value = options.get(name);
    if (value === undefined) {
      throw new Error(`--${name} is required`);
    }
    return value;
  };
  const head = options.get("head") ?? "HEAD";
  const until = options.get("until") ?? "HEAD";
  const commands = {
    stats: () => ({ Stats: options.get("rev") ?? "HEAD" }),
    affected: () => ({ Affected: [required("base"), head] }),
    analyze: () => ({ Analyze: required("file") }),
    plan: () => ({ Plan: [required("base"), head, options.get("out-dir")] }),
    blame: () => ({
      History: { test: required("test"), after: required("since"), until },
    }),
    why: () => ({ Why: [required("test"), required("base"), head] }),
    replay: () => ({
      History: {
        since: required("since"),
        until,
        out: options.get("out") ?? null,
        hubs: options.has("hubs"),
      },
    }),
  };
  if (!Object.hasOwn(commands, command)) {
    throw new Error(usage);
  }
  const config = options.get("config");
  if (config === undefined) {
    throw new Error(
      "--config is required: the repository configuration (see README.md)",
    );
  }
  const repo = options.get("repo") ?? ".";
  // Configuration and repository failures take precedence over missing command arguments.
  try {
    return {
      config,
      repo,
      operation: { Ok: commands[command as keyof typeof commands]() },
    };
  } catch (error) {
    return { config, repo, operation: { Err: error.message } };
  }
}
