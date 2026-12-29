# VSWork

VSWork extends Code - OSS into a unified workspace for code, documents,
spreadsheets, presentations, design, and media, with native support
for multiple AI agents.

**`main` is locked.** Never commit, merge, or push directly to `main`, even locally. Use a feature branch and a pull request.

## Repository layout

- DO keep product code and assets in `src/`.
- DO keep standalone test suites and automation in `test/`.
- DO keep distribution assembly in `build/`.
- DO keep build logic with the component that owns it.
- DON'T import root distribution scripts from components.
- DO keep distribution entry points in `build/<target>/index.ts`.
- DO keep component build and test tasks in `src/<component>/build/`.
- DO preserve `extensions/` and `resources/` at the application root in packaged builds.

```text
vswork/                # Repository root
├── .github/           # GitHub workflows, actions, and issue templates
├── build/             # Compilation, bundling, and release tooling
│   ├── linux/         # Linux desktop packages
│   ├── windows/       # Windows installers
│   ├── macos/         # macOS disk images
│   ├── client/        # Standalone browser UI
│   ├── server/        # Headless and combined server packages
│   ├── config/        # Shared TypeScript and security checks
│   ├── docker/        # Container image for VSWork Server
│   └── runtimes/      # Isolated Node.js dependencies for server and web packages
├── src/               # Product source and assets
│   ├── agents/        # Agent Host services and provider integration
│   ├── artcraft/      # Rust editing engines and browser bindings
│   ├── cli/           # Rust command-line client and remote tunnels
│   ├── core/          # Shared utilities, bootstrap and localization
│   │   └── build/     # Workspace compilation and runtime module paths
│   ├── desktop/       # Electron entry points and native windows
│   │   ├── build/     # Desktop development and launcher tasks
│   │   ├── packaging/ # Linux and Windows installer inputs
│   │   └── resources/ # Desktop icons, launchers, completions and README image
│   ├── editor/        # Code editor and Monaco
│   ├── extensions/    # Built-in extensions, themes, and language support
│   ├── platform/      # Platform services and shared Agent Host contracts
│   ├── server/        # Remote server and server CLI
│   │   └── resources/ # Server launchers and CLI helpers
│   ├── sessions/      # Sessions window and mobile application
│   ├── web/           # Browser entry points
│   │   └── resources/ # Web manifest and icons
│   └── workbench/     # Workspace UI, contributions and extension host
│       └── src/api/vscode-dts/ # Stable and proposed extension APIs
├── test/              # Test suites, fixtures, and automation
├── dist/              # Distributions and release archives
├── .build/            # Compiled code, bundles, caches, binaries, and logs
├── .vscode-test/      # Isolated user data and extensions for test runs
└── node_modules/      # Installed JavaScript dependencies
```

## Component workspaces

Run `bun install` at the root for web development and isolated Node tests.
Run `bun run setup` for Platform tests and native desktop or server builds.
Bun discovers component manifests under `src/*`. The CLI and ArtCraft use Cargo through Bun scripts.

- DO keep production dependencies acyclic.
- DO use relative imports within a component.
- DO give each component a workflow in `.github/workflows/`.
- DO keep component tests in `src/<component>/tests/`, mirroring feature paths under `src/`.
- DO declare each dependency in the consuming workspace's `package.json`.
- DO use `workspace:*` for local packages and import their exported subpaths, such as `@vswork/core/common/uri.js`.
- DON'T combine Electron native modules with the Node.js installations in `build/runtimes/`.

## Build and verify

Run `bun run build`, `bun run check`, or `bun run test` inside a component.
Each build writes production modules and assets to that component's `dist/`.
Dependencies build into their own `dist/` directories. The files use runtime
paths so the root build can combine them in `.build/out/`. Tests and development
launchers use the assembled tree.

| Workspace | Additional commands |
| --- | --- |
| `desktop`, `web`, `server` | `bun run dev`, `bun run bundle`, `bun run package` |
| `server` | `bun run bundle:web`, `bun run package:web` |
| `editor` | `bun run package` builds Monaco |
| `sessions` | `bun run dev --mobile` serves the phone UI; `bun run bundle` builds it |
| `extensions` | `bun run dev` watches extensions; `bun run build:web` builds browser extensions |
| `cli` | `bun run dev` watches the Rust sources |

At the root, `bun run build` updates changed outputs. Use `--force` to
rebuild all workspaces and extensions.
`bun run compile` includes type checks. `bun run test` runs build tooling
and Node tests. `bun run test:build` runs only build tooling tests.
`bun run test:all` also runs Electron and integration tests.
`bun run package` packages the current desktop platform.

- DO run `bun run transpile-client` once before running workspace `test:electron` suites.
- DON'T add full application assembly to isolated Node tests.

- DON'T edit generated `dist/` or `.build/` trees.
- DO keep packaged entry points and `vs/` runtime module IDs stable.
- DO update `src/core/build/layout.ts` when moving module roots.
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

## Support multiple AI agents

- DO integrate agents through the native Agent Host.
- DO keep shared features provider-independent.
- DON'T make Copilot a requirement for other agents.

## Integrate ArtCraft editors

VSWork owns the files. ArtCraft provides the editing experience.

- DO use ArtCraft for rendering, editing, and format conversion.
- DO let VSWork manage files, tabs, commands, saving, and recovery.
- DO follow native VS Code editor conventions.
- DON'T duplicate existing workbench functionality.
- DON'T access the filesystem directly from ArtCraft.
- DON'T overwrite import-only files. Use Save As.
