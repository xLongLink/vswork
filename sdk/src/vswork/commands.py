from typing import Protocol


class Commands(Protocol):
    async def execute(self, command_id: str, *args: object) -> object:
        """Run a workbench command and await its result."""
        ...
