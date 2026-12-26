# VSWork agent instructions

VSWork extends Visual Studio Code to bring code, documents, spreadsheets, presentations, design, and media into one editor.
The goal is to work on all these files side by side, with the same Explorer, tabs, shortcuts, and save commands.

## Modernize the codebase

- DO simplify the code you change in small, reviewable steps.
- PREFER existing platform services over new dependencies or abstractions.
- DO preserve extension compatibility and familiar editor behavior during refactors.
- DO follow the [upstream architecture, coding, and validation guidance](.github/copilot-instructions.md).
- PREFER `CancellationToken` and `CancellationTokenSource` internally. Adapt `AbortSignal` only at [native or third-party API boundaries](.github/copilot-instructions.md#cancellation).

## Integrate ArtCraft editors

ArtCraft uses Rust engines compiled to WebAssembly. Each engine handles document rendering, editing, and file formats.
VSWork manages files, tabs, commands, and unsaved changes.

- DO load each engine only when its editor opens.
- DO isolate document state across tabs and editor groups.
- DO run `bash build/artcraft/install.sh .` after compiling locally to populate `out/vs/artcraft`.
- DO preserve the ArtCraft engine patches against pinned upstream versions.
- DON'T overwrite an import-only file. Offer Save As in a writable format.
- DO use native file and working copy services for local and remote resources.
- DO implement shared editor panes and inputs in `src/vs/workbench/contrib/artcraft/`.
- DO register the contribution in `src/vs/workbench/workbench.common.main.ts` for desktop and web.
- DO verify editing, saving, reopening, and recovery with two documents open in the same engine.

## Sync upstream releases

- DON'T merge `microsoft/vscode` history into `main`.
- DO implement VSWork workbench changes directly in the source tree.
- DO use the [stable release workflow](.github/workflows/sync.yml) to advance the version in [package.json](package.json) one release at a time.
