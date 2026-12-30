from collections.abc import AsyncIterator, Mapping
from typing import Protocol


class Transport(Protocol):
    """Internal connection shared by the feature clients in one session."""

    async def request(self, method: str, params: Mapping[str, object]) -> object:
        """Await the matching reply or raise the reported error."""
        ...

    def subscribe(self, event: str) -> AsyncIterator[object]:
        """Stream notifications until the subscription ends."""
        ...
