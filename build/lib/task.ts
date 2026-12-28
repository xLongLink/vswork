/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { once } from "node:events";
import log, { style } from "./log.ts";

export interface Task {
  (): void | Promise<unknown> | NodeJS.ReadableStream;
  taskName?: string;
}

const tasks = new Map<string, Task>();

export function names() {
  return tasks.keys();
}

export function get(name: string) {
  const action = tasks.get(name);
  if (!action) {
    throw new Error(`Unknown build task: ${name}`);
  }
  return action;
}

export async function run(names: string[]) {
  await Promise.all(names.map(get).map(execute));
}

export function task(name: string, fn: Task): Task;
export function task(fn: Task): Task;
export function task(...args: [string, Task] | [Task]): Task {
  const action = args.length === 2 ? define(...args) : args[0];
  if (!action.taskName) {
    throw new Error("A build task needs a name");
  }
  tasks.set(action.taskName, action);
  return action;
}

export function series(...steps: Task[]) {
  return async () => {
    for (const step of steps) {
      await execute(step);
    }
  };
}

export function parallel(...steps: Task[]) {
  return async () => {
    await Promise.all(steps.map(execute));
  };
}

export function define(name: string, action: Task): Task {
  return Object.assign(() => action(), { taskName: name });
}

async function execute(action: Task) {
  const name = action.taskName;
  if (name) {
    log("Starting", style("cyan", name), "...");
  }
  const start = performance.now();
  const result = action();
  if (result instanceof Promise) {
    await result;
  } else if (result) {
    const end = once(result, "end");
    result.resume();
    await end;
  }
  if (name) {
    log(
      "Finished",
      style("cyan", name),
      "after",
      style("magenta", `${Math.round(performance.now() - start)} ms`),
    );
  }
}
