# VSWork web client

The browser client uses the compiled VSWork runtime, including Monaco and ArtCraft. From a prepared repository checkout run `bun run build:workspace-web` at the root to build `dist/workspace-runtime` and `web/dist`. For a separate checkout of `web/`, point `VSWORK_RUNTIME` at a copy of that runtime directory.

Run from `web/` with Bun 1.5:

```sh
bun install --frozen-lockfile
bun run dev
```

Open `http://127.0.0.1:5173`, enter the API origin and session token, then choose a workspace. The API must allow the web client's origin. Remote origins require HTTPS. A loopback HTTP origin also works through an SSH tunnel.

Open a file and use **Save** or Ctrl/Cmd+S. If the connection drops, keep the page open and choose **Reconnect** when the API returns. The current draft stays in memory. If the server restarts with a different token, copy any edits before signing in again.

The command palette includes **VSWork: Disconnect**, **VSWork: Reconnect**, and **VSWork: Connect in New Window**. One browser tab opens one workspace. On a server with terminal access enabled:

- Use **Terminal: Create New Terminal** for an interactive shell.
- Use **Tasks: Run Task** to run configured shell and process tasks. Each starts at the project root. Only approve commands you trust.
- Open a Git repository root to view, stage and unstage changes in Source Control. Use the terminal for commits and other Git operations.

`bun run build` produces a static site in `dist/`. Use `bun run check` and `bun run test` for verification. `src/protocol.d.ts` is a generated copy of the API v1 contract. No server source is needed to build or run the client.

## Desktop development

Build the web client and the API first. Run `bun run desktop /absolute/path/to/project` in `web/`. The launcher uses the repository's Linux Electron binary and `../api/dist/server.js` by default. Override `ELECTRON` and `VSWORK_API` to use other installations.

The first desktop launch starts a managed local API with terminal access enabled. Later launches for the same user forward folders to the running Electron instance. Each folder opens in its own window. All windows share access to all folders opened during the session, so only launch trusted folders with distinct names. The API shuts down when Electron exits. The desktop launcher is separate from the existing packaged VSWork application.
