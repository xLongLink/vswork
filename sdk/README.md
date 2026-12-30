# VSWork Python SDK

This project defines proposed Python interfaces only. There is no connection
factory, transport implementation, or editor-side bridge yet.

## Development

From the repository root, use [uv](https://docs.astral.sh/uv/) to set up
the SDK and check the imports:

```sh
cd sdk
uv sync --locked
uv run python -c "from vswork import VSWork; from vswork.transport import Transport"
uv build
```

## Architecture

```mermaid
sequenceDiagram
    participant App as Python script
    participant SDK as VSWork.editors
    participant T as Shared transport
    participant B as Workbench bridge (TypeScript)
    participant E as IEditorService
    App->>SDK: await editors.open(uri)
    SDK->>T: request("editors.open", {"uri": uri})
    T->>B: Request with ID
    B->>E: openEditor
    E-->>B: Outcome
    B-->>T: Result or error with same ID
    T-->>SDK: Complete request
    SDK-->>App: Return or raise
    App->>SDK: Iterate editors.active_changes()
    SDK->>T: subscribe("editors.activeChanged")
    T->>B: Start subscription
    loop While subscribed
        E-->>B: Active editor changed
        B-->>T: Notification
        T-->>SDK: Payload
        SDK-->>App: URI or None
    end
```

An active editor change can originate from a user action or another client.
It is independent of the reply to `open`.

## Component boundaries

- [`VSWork`](src/vswork/client.py) groups feature clients for one window.
- [`Editors`](src/vswork/editors.py) and [`Commands`](src/vswork/commands.py)
  expose Python methods. Their future implementations will translate arguments
  and validate replies and events.
- [`Transport`](src/vswork/transport.py) will correlate replies with requests
  and route subscriptions over a shared connection. The wire format and
  connection mechanism are undecided.
- The proposed bridge in `web/workbench` will authorize requests and dispatch
  them to existing services such as [IEditorService](../web/workbench/src/services/editor/common/editorService.ts)
  and [ICommandService](../web/platform/src/commands/common/commands.ts).
  VSWork retains ownership of files, tabs, saving, and recovery.

## Proposed usage

This example assumes a connected session supplied by a future implementation.

```python
from vswork import VSWork

async def review(session: VSWork, uri: str) -> None:
    await session.editors.open(uri)
    await session.commands.execute("workbench.action.splitEditor")
    async for resource in session.editors.active_changes():
        print(resource)
```

Future features such as terminals and debugging can share the same session
and transport. Each feature would define its Python interface and corresponding
workbench handlers.
