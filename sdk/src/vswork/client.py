from typing import Protocol

from .commands import Commands
from .editors import Editors


class VSWork(Protocol):
    """A session scoped to one workbench window."""

    @property
    def commands(self) -> Commands: ...

    @property
    def editors(self) -> Editors: ...
