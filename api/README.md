# VSWork workspace API

Run from `api/` with Bun 1.5:

```sh
bun install --frozen-lockfile
bun run dev /absolute/path/to/project
```

Pass one or more trusted directories with distinct base names. The API binds to `127.0.0.1:8787` and prints a random session token unless `VSWORK_TOKEN` is set. Anyone with this token can read and edit files in **all** configured directories. Use a strong secret and protect server logs.

`bun run build` produces `dist/server.js` and `dist/workspace.js`. Keep both files together. Run `bun dist/server.js /absolute/path/to/project` to launch the built API. Use `bun run check` and `bun run test` for verification.

## Lifecycle

| Setting | Behavior |
| --- | --- |
| `LIFECYCLE=persistent` (default) | The API stays up. A workspace worker exits 30 minutes after its last socket closes. |
| `LIFECYCLE=managed` | Workers and the API exit after 30 seconds without an open workspace, including after startup. |
| `IDLE_MS` | Override the idle interval in milliseconds. |
| `PORT` | Override the listening port. |
| `WEB_ORIGIN` | Allow this browser origin (default `http://127.0.0.1:5173`). |

Each active folder has one worker shared by its clients. Reopening a stopped workspace starts a new worker. Use SIGTERM or SIGINT to stop the API and its workers. Service installation and desktop startup are external to this version.

For remote use, keep the listener on loopback. Forward the port over SSH or put an HTTPS reverse proxy on the same host with WebSocket upgrades enabled. Set `WEB_ORIGIN` to the trusted web client's origin. Use the HTTPS origin as the API address when connecting through a proxy.

## Protocol v1

- `GET /v1/health` returns public liveness information.
- `GET /v1/workspaces` requires `Authorization: Bearer <token>` and returns a list of workspace names and states.
- Connect to `/v1/workspace` over WebSocket. Send `{"workspace":"project","token":"..."}` within five seconds. The first reply lists the root.
- Send one JSON operation at a time. `list` and `read` take a relative `path` with `/` separators. `save` also requires `text` and the `revision` returned by `read`. A stale revision returns an error.

`protocol.json` defines the wire types. Run `bun run contract` to regenerate `src/protocol.d.ts`. Publish that declaration to clients when changing the contract. The web client keeps its own generated copy.

This first version edits existing UTF-8 text files up to 1 MiB. It skips symlinks and rejects parent traversal. Writes replace files by rename, retaining ordinary permission bits. Use trusted directories only: workers run as the API user and do not provide OS sandboxing or protection against concurrent filesystem manipulation.
