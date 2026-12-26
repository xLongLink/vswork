# VSWork

VSWork extends Code - OSS into a unified workspace for code, documents,
spreadsheets, presentations, design, and media, with native support
for multiple AI agents.

## Modernize the codebase

- DO simplify existing code and remove obsolete dependencies.
- DO preserve extension compatibility and native editor behavior.
- PREFER existing platform services over new abstractions.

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
