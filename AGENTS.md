# VSWork

VSWork extends Code - OSS into a unified workspace for code, documents,
spreadsheets, presentations, design, and media.

**`main` is locked.** Never commit, merge, or push directly to `main`, even locally. Use a feature branch and a pull request.

## Repository layout

- DO keep backend code in `api/` and user interfaces in `web/`.
- DO keep standalone test suites under the owning component's `tests/` directory.
- DO keep build logic with the component that owns it.
- DO keep component build and test tasks in the component's `build/` directory.
- DO preserve `extensions/` and `resources/` at the application root in packaged builds.

```text
vswork/                # Repository root
├── .github/           # GitHub workflows, actions, and issue templates
├── Makefile           # Combined development and verification targets
├── api/               # Workspace API and versioned protocol
│   ├── cli/           # Rust command-line client and remote tunnels
│   ├── protocol.json  # Source schema for API and web protocol types
│   └── src/           # Single-workspace API
├── web/               # Browser application
│   ├── src/           # Project launcher and workspace client
│   ├── build/         # Browser runtime assembly and TypeScript configuration
│   ├── artcraft/      # Browser bindings and editor builds
│   ├── core/          # Shared utilities, bootstrap and localization
│   │   └── build/     # Workspace compilation and runtime module paths
│   ├── editor/        # Code editor and Monaco
│   ├── extensions/    # Built-in extensions, themes, and language support
│   ├── platform/      # Platform services
│   └── workbench/     # Workspace UI, contributions and extension host
│       └── src/api/vscode-dts/ # Stable and proposed extension APIs
└── sdk/               # Proposed Python interfaces
```

## Component workspaces

`make install` installs `api/` and `web/` from their separate Bun lockfiles.
`web/package.json` lists the browser workspaces. The CLI and ArtCraft use Cargo through Bun scripts.

- DO keep production dependencies acyclic.
- DO use relative imports within a component.
- DO give each component a workflow in `.github/workflows/`.
- DO keep component tests in the component's `tests/` directory, mirroring its `src/` tree.
- DO declare each dependency in the consuming workspace's `package.json`.
- DO use `workspace:*` for local packages and import their exported subpaths, such as `@vswork/core/common/uri.js`.

## Build and verify

`make check`, `make test` and `make build` run both applications. Each accepts
`bun run check`, `bun run test` and `bun run build` in its own directory.
Production builds write `api/dist/` and `web/dist/`.

- DON'T add full application assembly to isolated Node tests.

- DON'T edit generated `dist/` or `.build/` trees.
- DO keep packaged entry points and `vs/` runtime module IDs stable.
- DO update `web/core/build/layout.ts` when moving module roots.
- DO verify affected bundles when changing module paths, worker entry points or localization.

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
