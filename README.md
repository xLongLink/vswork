<div align="center">

<img src="src/resources/readme/workspace.svg" width="820" alt="Code, documents, spreadsheets, design files, audio and video all open in one VSWork window." />

<h1>VSWork</h1>

One editor that can **open and edit any file**.


[![Latest release](https://img.shields.io/github/v/release/xLongLink/vswork)](https://github.com/xLongLink/vswork/releases/latest)
[![Checks](https://github.com/xLongLink/vswork/actions/workflows/checks.yml/badge.svg)](https://github.com/xLongLink/vswork/actions/workflows/checks.yml)
[![Container](https://img.shields.io/badge/ghcr.io-vswork-285eb9)](https://github.com/xLongLink/vswork/pkgs/container/vswork)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE.txt)

</div>

<br >

## Goals

- Keep the familiar VSCode interface.
- Open an edit all the file types.
- Client + Server architecture for remote work

<br >

## Editors

<table width="100%">
  <tr><th width="400" align="left">Engine</th><th width="700" align="left">File type</th></tr>
  <tr><td><a href="https://github.com/microsoft/vscode"><img src="src/sessions/src/browser/media/vscode-icon.svg" width="22" align="absmiddle" alt="">&nbsp; VS Code</a></td><td>Code, text, configuration files and notebooks</td></tr>
  <tr><td><a href="https://github.com/storytold/wordcraft"><img src="https://raw.githubusercontent.com/storytold/wordcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.wordcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; WordCraft</a></td><td>Documents</td></tr>
  <tr><td><a href="https://github.com/storytold/gridcraft"><img src="https://raw.githubusercontent.com/storytold/gridcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.gridcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; GridCraft</a></td><td>Spreadsheets</td></tr>
  <tr><td><a href="https://github.com/storytold/deckcraft"><img src="https://raw.githubusercontent.com/storytold/deckcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.deckcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; DeckCraft</a></td><td>Presentations</td></tr>
  <tr><td><a href="https://github.com/storytold/pdfcraft"><img src="https://raw.githubusercontent.com/storytold/pdfcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.pdfcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; PdfCraft</a></td><td>PDFs</td></tr>
  <tr><td><a href="https://github.com/storytold/cadcraft"><img src="https://raw.githubusercontent.com/storytold/cadcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.cadcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; CADCraft</a></td><td>CAD drawings</td></tr>
  <tr><td><a href="https://github.com/storytold/figcraft"><img src="https://raw.githubusercontent.com/storytold/figcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.figcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; FigCraft</a></td><td>Interface design</td></tr>
  <tr><td><a href="https://github.com/storytold/vectorcraft"><img src="https://raw.githubusercontent.com/storytold/vectorcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.vectorcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; VectorCraft</a></td><td>Vector graphics</td></tr>
  <tr><td><a href="https://github.com/storytold/designcraft"><img src="https://raw.githubusercontent.com/storytold/designcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.designcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; DesignCraft</a></td><td>Page layout</td></tr>
  <tr><td><a href="https://github.com/storytold/photocraft"><img src="https://raw.githubusercontent.com/storytold/photocraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.photocraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; PhotoCraft</a></td><td>Images</td></tr>
  <tr><td><a href="https://github.com/storytold/lightcraft"><img src="https://raw.githubusercontent.com/storytold/lightcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.lightcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; LightCraft</a></td><td>RAW photos</td></tr>
  <tr><td><a href="https://github.com/storytold/anicraft"><img src="https://raw.githubusercontent.com/storytold/anicraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.anicraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; AniCraft</a></td><td>Animation</td></tr>
  <tr><td><a href="https://github.com/storytold/effectcraft"><img src="https://raw.githubusercontent.com/storytold/effectcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.effectcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; EffectCraft</a></td><td>Compositing</td></tr>
  <tr><td><a href="https://github.com/storytold/filmcraft"><img src="https://raw.githubusercontent.com/storytold/filmcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.filmcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; FilmCraft</a></td><td>Video</td></tr>
  <tr><td><a href="https://github.com/storytold/soundcraft"><img src="https://raw.githubusercontent.com/storytold/soundcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.soundcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; SoundCraft</a></td><td>Audio</td></tr>
  <tr><td><a href="https://github.com/storytold/materialcraft"><img src="https://raw.githubusercontent.com/storytold/materialcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.materialcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; MaterialCraft</a></td><td>Material graphs</td></tr>
  <tr><td><a href="https://github.com/storytold/texturecraft"><img src="https://raw.githubusercontent.com/storytold/texturecraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.texturecraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; TextureCraft</a></td><td>3D textures</td></tr>
</table>

<br >

## Build from source

Run `bun run setup` from the repository root, then `bun run build`.
Setup uses the frozen lockfiles and runs dependency scripts through Bun.

| Command | Purpose |
| --- | --- |
| `bun run build` | Update the client and built-in extensions. Use `--client-only` to skip extensions or `--force` to rebuild. |
| `bun run watch` | Rebuild and type-check as you edit. |
| `bun run check` | Type-check the client without emitting files. |
| `bun run bundle desktop --minify` | Bundle `desktop`, `server`, `server-web`, or `web` from source. |
| `bun run package` | Build and package the desktop app for the current platform. |
| `bun run clean` | Remove client and bundle outputs and their incremental state. |

[Development builds](build/index.ts) report file discovery, preparation, client, and extension times.
Client and extension builds can run in parallel. Use the total for elapsed time.
[Production bundles](build/bundle/index.ts) report entry points, localization, post-processing, source maps, and assets separately.

## Roadmap

### 1. Simplify the codebase

- [ ] Remove built-in AI features and Copilot dependencies.
- [ ] Remove unused features, dead code and unnecessary dependencies.
- [ ] Retire obsolete workarounds and modernize outdated code.
- [ ] Replace custom implementations with maintained libraries where practical.

### 2. Modernize development

- [ ] Migrate development and build tools to Bun.
- [ ] Simplify dependency management across desktop, server and web builds.
- [ ] Shorten local build times and simplify CI/CD pipelines.

### 3. Unify the editor

- [x] Integrate 16 ArtCraft editors.
- [ ] Build essential extension features into VSWork.
- [ ] Remove the extension marketplace.
- [ ] Remove the JavaScript extension host.
- [ ] Switch between projects in a single window.

### 4. Go native

- [ ] Replace Electron with Tauri.
- [ ] Migrate core services to Rust one at a time.
- [ ] Rewrite the remaining JavaScript and TypeScript components in Rust.
- [ ] Remove the Node.js runtime dependency.
- [ ] Ship a fully native Rust editor.

<br >
<br >

---

<div align="center">
LongLink 2026

[Website](https://longlink.dev/) &nbsp; - &nbsp; [License](./LICENSE.txt) &nbsp; - &nbsp; [Contact](mailto:info@longlink.dev)

</div>

---
