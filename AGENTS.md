# VSWork

VSWork extends Code - OSS into a unified workspace for code, documents,
spreadsheets, presentations, design, and media.

**`main` is locked.** Never commit, merge, or push directly to `main`, even locally. Use a feature branch and a pull request.

## Repository layout

- DO keep single-workspace server code and the wire schema in `api/`.
- DO keep the browser application in `web/` and the Python SDK in `sdk/`.
- DO keep build logic with its owning component.
- DO keep component tests in `tests/` alongside `src/`.
- DO keep production dependencies acyclic.
- DO use relative imports within a component.
- DO declare dependencies in the consuming workspace's `package.json`.
- DO use `workspace:*` for local packages and import their exported subpaths, such as `@vswork/core/common/uri.js`.

## Build and verify

Run these commands from the repository root with Bun 1.5 and Make:

| Command | Purpose |
| --- | --- |
| `make install` | Install API and web dependencies from their lockfiles |
| `make api WORKSPACE=/path/to/project` | Serve one workspace on port 8787 |
| `make web` | Build and serve the browser client on port 5173 |
| `make contract` | Regenerate API and web declarations and browser validators from `api/protocol.json` |
| `make check` | Type-check API and web |
| `make test` | Run API and web test suites |
| `make build` | Build `api/dist/` and `web/dist/` |
| `bun run --cwd web/editor package` | Package Monaco in `web/.build/monaco/` |

- DO run `make contract` after changing the wire schema.
- DON'T edit generated `dist/` or `.build/` trees.
- DO keep packaged entry points and `vs/` runtime module IDs stable.
- DO update `web/core/build/layout.ts` when moving module roots.
- DO verify affected bundles when changing module paths, worker entry points or localization.
- DON'T add full application assembly to isolated tests.

## Modernize the codebase

- DO simplify existing code and remove obsolete dependencies.
- DO preserve extension compatibility and native editor behavior.
- PREFER existing platform services over new abstractions.

## Preserve behavior during cleanup

- DO run existing tests for affected features.
- DO compare UI changes visually before merging.
- DON'T trade functionality for fewer lines of code.
- PREFER native APIs, then maintained drop-in libraries.
- PREFER removing entire duplicate or obsolete implementations.
- DO keep custom code when replacements need extensive compatibility layers.
- DO get approval before making unavoidable user-visible changes during cleanup.
- DO preserve appearance, keyboard shortcuts, focus, accessibility, and pointer behavior.
- DO consider only actively maintained replacement libraries with at least 1,000 GitHub stars.

## Integrate ArtCraft editors

VSWork owns the files. ArtCraft provides the editing experience.

- DO use ArtCraft for rendering, editing, and format conversion.
- DO let VSWork manage files, tabs, commands, saving, and recovery.
- DO follow native VS Code editor conventions.
- DON'T duplicate existing workbench functionality.
- DON'T access the filesystem directly from ArtCraft.
- DON'T overwrite import-only files. Use Save As.
