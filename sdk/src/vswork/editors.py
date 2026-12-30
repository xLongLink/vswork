from collections.abc import AsyncIterator
from typing import Protocol


class Editors(Protocol):
    async def open(self, uri: str) -> None:
        """Open a resource in the workbench."""
        ...

    def active_changes(self) -> AsyncIterator[str | None]:
        """Yield the active resource URI, or None when there is no resource."""
        ...
