# VSWork

VSWork extends Code - OSS into a unified workspace for code, documents,
spreadsheets, presentations, design, and media, with native support
for multiple AI agents.

## Repository layout

- DO keep product code and assets in `src/`.
- DO keep standalone test suites and automation in `test/`.
- DO keep build tools, development scripts, and packaging inputs in `build/`.
- DO preserve `extensions/` and `resources/` at the application root in packaged builds.

```text
vswork/                # Repository root
├── .github/           # GitHub workflows, actions, and issue templates
├── build/             # Compilation, bundling, and release tooling
│   ├── client/        # Workspace builds and runtime module paths
│   ├── config/        # Shared TypeScript and security checks
│   ├── docker/        # Container image for VSWork Server
│   ├── lint/          # Custom Oxlint rules and their tests
│   ├── packaging/     # Linux and Windows installer inputs
│   ├── runtimes/      # Server and web dependency manifests
│   └── scripts/       # Commands to launch, test, and maintain VSWork
├── src/               # Product source and assets
│   ├── agents/        # Agent Host services and provider integration
│   ├── cli/           # Rust command-line client and remote tunnels
│   ├── core/          # Shared utilities, bootstrap and localization
│   ├── desktop/       # Electron entry points and native windows
│   ├── editor/        # Code editor and Monaco
│   ├── extensions/    # Built-in extensions, themes, and language support
│   ├── platform/      # Platform services and shared Agent Host contracts
│   ├── resources/     # Icons, launchers, completions, and README images
│   ├── server/        # Remote server and server CLI
│   ├── sessions/      # Sessions window and mobile application
│   ├── typings/       # Shared ambient declarations
│   ├── vscode-dts/    # Stable and proposed extension APIs
│   ├── web/           # Browser entry points
│   └── workbench/     # Workspace UI, contributions and extension host
├── test/              # Test suites, fixtures, and automation
├── .build/            # Build caches, downloaded binaries, and logs
├── .vscode-test/      # Isolated user data and extensions for test runs
├── node_modules/      # Installed JavaScript dependencies
└── out/               # Compiled client and server
```

## Component workspaces

The application uses private Bun workspaces. Each has a `package.json`,
`tsconfig.json`, and `src/` tree. Install dependencies at the repository
root with `bun run setup`. The Rust CLI uses Cargo in `src/cli/`.

- DO keep production dependencies acyclic.
- DO use relative imports within a component.
- DO keep component tests next to the features they cover.
- DO declare each dependency in the consuming workspace's `package.json`.
- DO use `workspace:*` for local packages and import their exported subpaths, such as `@vswork/core/common/uri.js`.
- DON'T combine Electron native modules with the Node.js installations in `build/runtimes/`.

## Build and verify

Run `bun run build`, `bun run check`, or `bun run test` inside the
component. Component builds emit the selected projects and their dependencies
into `out/`. Desktop, web and server also support `bun run dev`.

At the root, `bun run build --force` rebuilds the client and extensions.
`bun run compile` includes type checks. `bun run test` runs build tooling
tests. `bun run test-node` runs application tests after a build.
`bun run package` packages the current desktop platform.

- DON'T edit generated `out/` or `out-src-*` trees.
- DO keep packaged entry points and `vs/` runtime module IDs stable.
- DO update `build/client/layout.ts` and `build/ripple/vscode.jsonc` when moving module roots.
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
