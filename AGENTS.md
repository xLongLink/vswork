# VSWork

VSWork extends Code - OSS into a unified workspace for code, documents,
spreadsheets, presentations, design, and media, with native support
for multiple AI agents.

## Repository layout

```text
vswork/                # Repository root
├── .github/           # GitHub workflows, actions, and issue templates
├── build/             # Compilation, bundling, and release tooling
│   ├── docker/        # Container image for VSWork Server
│   └── lint/          # Custom Oxlint rules and their tests
├── cli/               # Rust command-line client and remote tunnels
├── extensions/        # Built-in extensions, themes, and language support
├── resources/         # Assets and launchers shipped with VSWork
│   ├── completions/   # Shell completions for the CLI
│   ├── darwin/        # macOS icons and launchers
│   ├── linux/         # Linux desktop integration and package templates
│   ├── readme/        # Screenshots for the README
│   ├── server/        # Server launchers and web app icons
│   └── win32/         # Windows icons and application resources
├── runtimes/          # Dependency manifests and installation settings
│   ├── server/        # Node.js server dependencies
│   └── web/           # Browser client dependencies
├── scripts/           # Commands to launch, test, and maintain VSWork
├── src/               # Editor, workbench, platform, and server source
├── test/              # Test suites, fixtures, and automation
├── .build/            # Build caches, downloaded binaries, and logs
├── .vscode-test/      # Isolated user data and extensions for test runs
├── node_modules/      # Installed JavaScript dependencies
└── out/               # JavaScript compiled from src/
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
