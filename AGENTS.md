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
│   ├── docker/        # Container image for VSWork Server
│   ├── lint/          # Custom Oxlint rules and their tests
│   ├── packaging/     # Linux and Windows installer inputs
│   ├── runtimes/      # Server and web dependency manifests
│   └── scripts/       # Commands to launch, test, and maintain VSWork
├── src/               # Product source and assets
│   ├── cli/           # Rust command-line client and remote tunnels
│   ├── extensions/    # Built-in extensions, themes, and language support
│   ├── resources/     # Icons, launchers, completions, and README images
│   └── vs/            # Editor, workbench, platform, and server
├── test/              # Test suites, fixtures, and automation
├── .build/            # Build caches, downloaded binaries, and logs
├── .vscode-test/      # Isolated user data and extensions for test runs
├── node_modules/      # Installed JavaScript dependencies
└── out/               # Compiled client and server
```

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
