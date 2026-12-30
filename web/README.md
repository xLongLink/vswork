# VSWork web client

Run from `web/` with Bun 1.5:

```sh
bun install --frozen-lockfile
bun run dev
```

Open `http://127.0.0.1:5173`, enter the API origin and session token, then choose a workspace. The API must allow the web client's origin. Remote origins require HTTPS. A loopback HTTP origin also works through an SSH tunnel.

Open a text file and use **Save** or Ctrl/Cmd+S. If the connection drops, keep the page open and choose **Reconnect** when the API returns. The current draft stays in memory. A page reload loses unsaved edits. If the server restarts with a different token, copy any edits before signing in again.

`bun run build` produces a static site in `dist/`. Use `bun run check` and `bun run test` for verification. `src/protocol.d.ts` is a generated copy of the API v1 contract. No server source is needed to build or run the client.
