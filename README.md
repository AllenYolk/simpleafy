<div align="center">

<img src="https://cdn.oleafly.com/brand/logo/png/oleafly-app-icon-pastel-256.png" alt="Simpleafy logo" width="112" height="112" />

# Simpleafy <sup><em>beta</em></sup>

[![Download for macOS (Apple Silicon)](docs/assets/readme/download-glass-macos.svg)](https://github.com/AllenYolk/simpleafy/releases/latest)
[![Download for Windows](docs/assets/readme/download-glass-windows.svg)](https://github.com/AllenYolk/simpleafy/releases/latest)
[![Download for Linux](docs/assets/readme/download-glass-linux.svg)](https://github.com/AllenYolk/simpleafy/releases/latest)

[![Open issues](https://img.shields.io/github/issues/AllenYolk/simpleafy?label=issues&color=22c55e)](https://github.com/AllenYolk/simpleafy/issues) [![Downloads](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FAllenYolk%2Fsimpleafy%2Fbadges%2F.github%2Fbadges%2Fdownloads.json)](https://github.com/AllenYolk/simpleafy/releases) [![CI](https://github.com/AllenYolk/simpleafy/actions/workflows/ci.yml/badge.svg)](https://github.com/AllenYolk/simpleafy/actions/workflows/ci.yml) [![Quality gate](https://sonarcloud.io/api/project_badges/measure?project=Oleafly_Oleafly&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=Oleafly_Oleafly) [![Coverage](https://sonarcloud.io/api/project_badges/measure?project=Oleafly_Oleafly&metric=coverage)](https://sonarcloud.io/component_measures?id=Oleafly_Oleafly&metric=coverage) [![Development status: ultra active](https://img.shields.io/badge/status-ultra_active-22c55e)](https://github.com/AllenYolk/simpleafy/pulse) [![Last commit](https://img.shields.io/github/last-commit/AllenYolk/simpleafy?label=last%20commit&color=22c55e)](https://github.com/AllenYolk/simpleafy/commits/main) [![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-22c55e.svg)](LICENSE) [![Discord](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fdiscord.com%2Fapi%2Fv10%2Finvites%2Fkt9bcCjgkP%3Fwith_counts%3Dtrue&query=%24.approximate_member_count&suffix=%20members&label=&color=5865F2&logo=discord&logoColor=white&cacheSeconds=600)](https://github.com/AllenYolk/simpleafy/discord) [![Stars](https://img.shields.io/github/stars/AllenYolk/simpleafy?style=social)](https://github.com/AllenYolk/simpleafy)

<a href="https://trendshift.io/repositories/99082"><img src="https://trendshift.io/api/badge/trendshift/repositories/99082/daily?language=TypeScript" alt="Simpleafy on Trendshift" width="250" height="55" /></a>

**A local LaTeX editor for research.**

Simpleafy is a free, open-source workspace for scientific research writing. The desktop app is local-first: it compiles LaTeX with the bundled Tectonic engine, or with latexmk against a system TeX distribution, and keeps every project as a Git repository with automatic checkpoints. You get Zotero, BibTeX, search across arXiv, Semantic Scholar, Crossref, PubMed and OpenAlex, proofreading tuned for academic prose, and Preflight checks for broken references, missing figures, blind-review leaks and PDF/UA. Claude Code, Codex and 13 more AI agents work in your project, with every edit as a diff you review. The CLI (`check`, `lint`, `mcp`, `compile`) opens all of it to terminals and CI.

<p>
  <a href="https://github.com/AllenYolk/simpleafy/releases/latest"><strong>Download free</strong></a>
· <a href="https://github.com/AllenYolk/simpleafy">Read the guides</a> · <a href="docs/development.md">Build from source</a>
</p>


Free forever · Open source · No Simpleafy account · No tracking

</div>

<div align="center">
  <img src="docs/assets/readme/oleafly-overview.png" alt="How Simpleafy fits together: Simpleafy Desktop and the Simpleafy CLI on your computer, with the AI agents, reference tools, Overleaf and Git hosts that Desktop connects to" width="100%" />
</div>

## Why Simpleafy

For years, research writing has been rented. Your research work sits on someone else's server, and the things a researcher needs most are locked behind a paid plan. With Simpleafy, you get all that for free. That means full version history, sync with any Git host, Zotero, grammar checking and AI agents on your own sign-in or key, on your own computer. It needs no account, sends no telemetry and works offline.

<p align="center">
  <img src="docs/assets/readme/hero-collab.png" alt="Simpleafy with a LaTeX research paper open: the file tree, outline and structure on the left, the source with seven coauthors' cursors and highlighted comments, and the compiled PDF" width="100%" />
</p>

- An editor made for long documents: completion for labels, citations and commands, live error checking, an outline of the whole project, Vim and Emacs keys, and a searchable palette of 236 LaTeX symbols.
- Compile on your own computer. Tectonic is built in, and TeX Live, MacTeX, MiKTeX or TinyTeX take over when a project needs a full distribution.
- Click in the PDF to jump to the source and back, and the last good PDF stays on screen while you fix an error.
- Every project is a Git repository you can push to any remote, and checkpoints save a snapshot after each successful compile.
- Cite from your Zotero library as you type, and search arXiv, Semantic Scholar, Crossref, PubMed and OpenAlex without leaving the editor.
- Spelling and grammar checks tuned for academic writing run on your computer.
- Preflight catches broken references, missing figures, fonts that didn't embed, accessibility gaps and anything that would unblind a review, before you submit.
- PDFs, images, `.bib` files and HTML pages open inside the project, each in its own viewer.
- Import from an arXiv source, a Git repository, a project archive or an Overleaf account.
- Coauthors still on an online LaTeX service like Overleaf? Edit the same project live with them from Simpleafy while they stay in its web editor. Live editing is experimental and off by default. Turn it on in Settings > Experimentation.
- The `oleafly` command compiles, checks and lints your projects from any terminal or CI job, with the same compilers and settings as the app.
- Claude Code, Codex and 13 more agents work inside your project, or connect any model, local ones included. AI is optional, and each change it makes is a diff you can review and undo.

## Bring your projects with you

Moving from an online LaTeX editor? Sign in to your account once from Simpleafy, pick the projects you want, and they come over with their files, compiler and main file, ready to compile. It works with a university's own server too.

Live editing goes further and needs no Git token. Turn it on and you and the coauthors who stay online work on the same project at once: typing, new files and renames reach both sides within a second or so, and you see where each person is working. If your connection drops, keep typing and it catches up when you're back. If your account signs in with Google, your institution or a passkey, use Sign in with your browser. Live editing is experimental. Turn it on in Settings > Experimentation.

<p align="center">
  <img src="docs/assets/readme/import-dialog.png" alt="Simpleafy Import a project dialog with options for local files, arXiv, a Git repository and Overleaf" width="100%" />
</p>

You can also start from a project ZIP, a Git repository, an arXiv source bundle, or an existing folder.

## AI agents that work inside your project

Pick an agent from the catalog and it works in your project with the source, the PDF and the compile log in reach. Each agent signs in with its own account and uses its own model. Simpleafy gives it the project and the tools around it.

<p align="center">
  <img src="docs/assets/readme/ai-agents.png" alt="Claude Code in Simpleafy revising a paragraph of a LaTeX paper, with the change shown as a diff" width="100%" />
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/readme/oleafly-assistant.png" alt="Simpleafy Assistant open beside the LaTeX source, with research skills to start from" width="100%" />
      <h3>Simpleafy Assistant</h3>
      The built-in assistant runs on a provider you connect or on a local model. It opens with research skills grouped by task: research, authoring, figures, review and submission.
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/readme/cli-agents.png" alt="CLI Agent tab in Simpleafy with Claude Code selected, beside the source and the PDF" width="100%" />
      <h3>CLI agents</h3>
      Choose Claude Code, Codex, Gemini CLI or another agent from the row above the message box. It works beside your source and the compiled PDF.
    </td>
  </tr>
</table>

<div align="center">
<table>
  <tr>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/claude-code.svg" alt="" width="40" height="40" /><br />Claude&nbsp;Code</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/codex.svg" alt="" width="40" height="40" /><br />Codex&nbsp;CLI</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/gemini-cli.svg" alt="" width="40" height="40" /><br />Gemini&nbsp;CLI</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/pi.svg" alt="" width="40" height="40" /><br />Pi</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/opencode.svg" alt="" width="40" height="40" /><br />OpenCode</td>
  </tr>
  <tr>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/openclaw.svg" alt="" width="40" height="40" /><br />OpenClaw</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/cline.svg" alt="" width="40" height="40" /><br />Cline</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/hermes-agent.svg" alt="" width="40" height="40" /><br />Hermes&nbsp;Agent</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/codebuddy.svg" alt="" width="40" height="40" /><br />CodeBuddy</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/kimi-code.svg" alt="" width="40" height="40" /><br />Kimi&nbsp;Code</td>
  </tr>
  <tr>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/grok.svg" alt="" width="40" height="40" /><br />Grok&nbsp;Build</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/cursor.svg" alt="" width="40" height="40" /><br />Cursor</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/deepseek-harness.png" alt="" width="40" height="40" /><br />DeepSeek Harness</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/qoder.svg" alt="" width="40" height="40" /><br />Qoder</td>
    <td align="center" valign="top" width="135"><img src="docs/assets/readme/agents/antigravity.svg" alt="" width="40" height="40" /><br />Antigravity&nbsp;CLI</td>
  </tr>
</table>
</div>

<p align="center"><sub>These marks identify compatible tools and remain the property of their respective owners. They do not imply endorsement.</sub></p>

Prefer a chat assistant? Connect a hosted provider, any OpenAI-compatible endpoint, or a local model in Ollama, llama.cpp or Lemonade.

- Every file change is a diff. Approve each one, let the assistant work on its own, or set rules per tool, and undo a single file or a whole turn.
- Plan mode maps the project before anything gets written.
- No API key? Inline edits and the image and equation tools can run on a CLI agent you're already signed in to.
- Five research skills ship with the app, covering the build-and-fix loop, literature sweeps, claim checks, manuscript review and pre-submission checks. `npx skills add AllenYolk/simpleafy` installs them in Claude Code, Codex and other agents too.
- A local MCP server lets an outside AI client use the same project tools. It listens on 127.0.0.1 only.
- `simpleafy mcp` gives Claude Code, Codex, Cursor and Gemini CLI the project tools over stdio, with the app open or closed.
- Each release includes `simpleafy.mcpb`. Open it and Claude Desktop installs Simpleafy as an extension. The MCP Registry lists it as `io.github.AllenYolk/simpleafy`.

AI is optional. The editor, compiler, PDF, citations, proofreading and checks all work with it off.

## LaTeX, compiled on your computer

Tectonic ships with the app, so a new project compiles without installing anything. When a project needs a full TeX distribution, switch it to latexmk with TeX Live, MacTeX, MiKTeX, or a TinyTeX that Simpleafy installs for you.

<p align="center">
  <img src="docs/assets/readme/editor-and-pdf.png" alt="Simpleafy source editor and compiled PDF side by side, with the file tree and the document outline" width="100%" />
</p>

- Click in the PDF to jump to the source, and back again, through SyncTeX.
- Compile errors link to the line that caused them, and the last good PDF stays on screen while you fix them.
- Completion and live diagnostics for labels, citations, commands, environments and file paths across the whole project.
- Spelling and grammar checks run locally and are tuned for academic writing.
- XeLaTeX, LuaLaTeX, and upLaTeX or pLaTeX for Japanese documents.

<p align="center">
  <img src="docs/assets/readme/pdf-viewer.png" alt="Simpleafy PDF viewer with two pages side by side and a search term highlighted on the page" width="100%" />
</p>

The PDF viewer has search, a document outline, single and two-page views, and fit to width or height.

## Citations and checks

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/readme/citations.png" alt="Citing a reference by typing @ in the Simpleafy editor" width="100%" />
      <h3>Cite from Zotero as you type</h3>
      Type <code>@</code> and part of an author, title or year to cite from your Zotero library. Simpleafy adds only that entry to the project's <code>.bib</code>. Citation Search covers arXiv, Semantic Scholar, Crossref, PubMed and OpenAlex.
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/readme/preflight.png" alt="Simpleafy Preflight with a submission score and a list of accessibility findings" width="100%" />
      <h3>Check before you submit</h3>
      Preflight finds broken references, missing figures, fonts that didn't embed, accessibility gaps, and anything that would reveal the authors in a blind review. It has profiles for arXiv, IEEE, ACM, journals and theses.
    </td>
  </tr>
</table>

## Git, history and a terminal

Every project is an ordinary folder with an ordinary Git repository. Stage, diff, commit, push and pull from the Source Control panel, or use your own terminal, since nothing is hidden from it. Checkpoints save a local snapshot after each successful compile, so you can roll back without making a commit.

<p align="center">
  <img src="docs/assets/readme/git-history.png" alt="Simpleafy Source Control panel with a diff, the commit graph and commit controls" width="100%" />
</p>

A terminal dock sits under the editor with up to ten tabs per project. Cmd-click (Ctrl-click) a file path in its output to open it at that line.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/readme/terminal.png" alt="Terminal dock under the Simpleafy editor showing Git status and the commit graph" width="100%" />
      <h3>A terminal under the editor</h3>
      Run Git, a build script or the <code>simpleafy</code> command in the project folder without leaving the window.
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/readme/versioning.png" alt="Simpleafy Versioning dialog listing a saved version for each compile, each with a Restore button" width="100%" />
      <h3>A version after every compile</h3>
      Versioning keeps a snapshot of the source after each successful compile. Restore any of them in one click, with no commit needed.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/readme/git-hosting.png" alt="Simpleafy Git hosting settings with GitHub, GitLab, Codeberg and another server to choose from" width="100%" />
      <h3>Your Git host, or your own server</h3>
      Add the address of the remote you use, then push, pull and fetch from the Source Control panel.
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/readme/local-storage.png" alt="Simpleafy Data Storage settings showing how much space projects, PDFs, Git history and app data take" width="100%" />
      <h3>See where the space goes</h3>
      Settings shows how much your projects, PDFs, Git history and the app's own data take on disk. Deleted projects wait in a Recycle Bin.
    </td>
  </tr>
</table>

The `oleafly` command works on the same projects from any terminal: compile, check before you submit, or lint the source without opening the app. Every command can print JSON with stable exit codes for scripts and CI. See the [command-line guide](docs/cli.md).

## Make Simpleafy your own

Simpleafy follows your system's light or dark setting, or you choose one. Pick an accent color, where the Home dock sits and what is drawn behind your projects. The editor has its own font, theme, colors and keybindings.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/readme/appearance-app.png" alt="Simpleafy Appearance settings with dock placement, background pattern, accent color and light or dark" width="100%" />
      <h3>Accent, dock and background</h3>
      Six accent colors, a dock on the left, bottom or right, and dots, a grid or nothing behind your projects.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/readme/dark-theme.png" alt="Simpleafy in the dark theme with LaTeX source beside the compiled PDF" width="100%" />
      <h3>Light or dark</h3>
      Switch from the toolbar, or let Simpleafy follow your system.
    </td>
  </tr>
</table>

## And a lot more

<details>
<summary>The 5 research skills that ship with Simpleafy</summary>

Skills are ordinary `SKILL.md` folders that follow the Agent Skills shape. Run one with a slash command, add your own, or share them with compatible CLI agents on the same computer.

The bundled `research-core` pack ships 5 skills. The names below are the IDs used by the catalog and in project settings.

| Category | Skills |
| --- | --- |
| Research and literature | `oleafly-literature-sweep` |
| Tooling and automation | `oleafly-latex-build` |
| Review and evidence | `oleafly-review-manuscript`, `oleafly-verify-claims` |
| Submission | `oleafly-pre-submission` |

</details>

<details>
<summary>Editor details</summary>

- A searchable palette of 236 LaTeX symbols.
- An outline rail on the editor's right edge marks each heading and the section you're reading. Open it for section numbers and the PDF page of each heading from the last compile.
- Viewers for the other files in a project: a PDF with the full preview toolbar, zoomable images, a searchable list for `.bib` files, and a live preview for HTML.
- Double-click a `.tex` file in your file manager and it opens in Simpleafy.
- Vim and Emacs keybindings, multi-file tabs, folding, search and replace across the project, and word count.
- Rename or move a file and Simpleafy updates the paths that point to it.
- Themes for light and dark mode, any installed font, editable syntax colors, and Zen mode.
- File icons are colored by file type. Switch to short type badges such as TEX or PDF in Settings > Appearance > Project.
- The interface is in English.
- Command palette on Cmd+K (Ctrl+K), and one search box for projects, documents, settings and tools on Cmd+Shift+F (Ctrl+Shift+F).

</details>

## Get started

1. [Download Simpleafy](https://github.com/AllenYolk/simpleafy/releases/latest) for your computer.
2. Create a blank project, import one, or open a folder you already have.
3. Press Cmd+Enter (Ctrl+Enter on Windows and Linux) to compile.

| Platform | Package | Download |
| --- | --- | --- |
| macOS · Apple Silicon | DMG | [![Download for macOS (Apple Silicon)](docs/assets/readme/download-glass-macos.svg)](https://github.com/AllenYolk/simpleafy/releases/latest) |
| macOS · Intel | DMG (`x64`) | [![Download for macOS (Intel)](docs/assets/readme/download-glass-macos-intel.svg)](https://github.com/AllenYolk/simpleafy/releases/latest) |
| Windows · x86_64 | MSI or EXE | [![Download for Windows](docs/assets/readme/download-glass-windows.svg)](https://github.com/AllenYolk/simpleafy/releases/latest) |
| Linux · x86_64 | AppImage, DEB, or RPM | [![Download for Linux (x86_64)](docs/assets/readme/download-glass-linux.svg)](https://github.com/AllenYolk/simpleafy/releases/latest) |
| Linux · ARM64 | AppImage, DEB, or RPM | [![Download for Linux (ARM64)](docs/assets/readme/download-glass-linux.svg)](https://github.com/AllenYolk/simpleafy/releases/latest) |

The Linux packages need glibc 2.35 or newer (Ubuntu 22.04, Debian 12 or later).

## Questions people ask

<details>
<summary>Do I need an account?</summary>

Not an Simpleafy account. You can write, compile and use Git without signing in to anything. Live editing with an online LaTeX service signs you in to that service, and the literature and Zotero tools use your own keys.

</details>

<details>
<summary>Does it work offline?</summary>

Yes. Writing, compiling, the PDF, proofreading, preflight, Git and checkpoints all run on your computer. LaTeX builds offline once the bundled engine has the packages it needs.

</details>

<details>
<summary>What goes over the network?</summary>

Only what you ask for: an online LaTeX service you import from or edit live, literature and DOI lookups, your Git host, hosted AI providers, MCP servers you connect, and optional font, dictionary and TeX distribution downloads. A local model keeps AI traffic on your computer.

</details>

## Learn more

- [Product guides](https://github.com/AllenYolk/simpleafy)
- [Feature map](docs/features.md)
- [Editor guide](docs/Editor.md)
- [PDF preview](docs/PDFPreview.md)
- [Citations and literature](docs/Citations.md)
- [Preflight and accessibility checks](docs/Preflight.md)
- [Compilation engines](docs/CompilationEngines.md)
- [Export](docs/Export.md)
- [Git and source control](docs/SourceControl.md)
- [Checkpoints](docs/Checkpoints.md)
- [AI Copilot](docs/AICopilot.md)
- [Skills](docs/Skills.md)
- [MCP integration](docs/mcp.md)
- [Command-line tool](docs/cli.md)
- [Development setup](docs/development.md)
- [Changelog](CHANGELOG.md)

## Community and support

Thank you to everyone who sent a pull request, and to the people whose issues shaped the most releases.

<p>
<a href="https://github.com/palmtenor" title="Teng Qin (palmtenor)"><img src="docs/assets/readme/contributors/palmtenor.svg" width="44" height="44" alt="palmtenor" /></a>
<a href="https://github.com/wahidmounir" title="wahidmounir"><img src="docs/assets/readme/contributors/wahidmounir.svg" width="44" height="44" alt="wahidmounir" /></a>
<a href="https://github.com/Jianxinnn" title="Jianx (Jianxinnn)"><img src="docs/assets/readme/contributors/Jianxinnn.svg" width="44" height="44" alt="Jianxinnn" /></a>
<a href="https://github.com/multics" title="Not AI (multics)"><img src="docs/assets/readme/contributors/multics.svg" width="44" height="44" alt="multics" /></a>
<a href="https://github.com/um1chc5" title="Vũ Vương An (um1chc5)"><img src="docs/assets/readme/contributors/um1chc5.svg" width="44" height="44" alt="um1chc5" /></a>
<a href="https://github.com/a-green-hand-jack" title="Jack Wu (a-green-hand-jack)"><img src="docs/assets/readme/contributors/a-green-hand-jack.svg" width="44" height="44" alt="a-green-hand-jack" /></a>
<a href="https://github.com/DEENUU1" title="Kacper Włodarczyk (DEENUU1)"><img src="docs/assets/readme/contributors/DEENUU1.svg" width="44" height="44" alt="DEENUU1" /></a>
<a href="https://github.com/mvanhorn" title="Matt Van Horn (mvanhorn)"><img src="docs/assets/readme/contributors/mvanhorn.svg" width="44" height="44" alt="mvanhorn" /></a>
<a href="https://github.com/vincencwolff" title="Alexander Wolff (vincencwolff)"><img src="docs/assets/readme/contributors/vincencwolff.svg" width="44" height="44" alt="vincencwolff" /></a>
<a href="https://github.com/ssbodda-powern" title="ssbodda-powern"><img src="docs/assets/readme/contributors/ssbodda-powern.svg" width="44" height="44" alt="ssbodda-powern" /></a>
<a href="https://github.com/Fravoj3" title="Fravoj3"><img src="docs/assets/readme/contributors/Fravoj3.svg" width="44" height="44" alt="Fravoj3" /></a>
<a href="https://github.com/Entrery901" title="Pavel Entrery (Entrery901)"><img src="docs/assets/readme/contributors/Entrery901.svg" width="44" height="44" alt="Entrery901" /></a>
<a href="https://github.com/CherryYang05" title="Minyang Bao (CherryYang05)"><img src="docs/assets/readme/contributors/CherryYang05.svg" width="44" height="44" alt="CherryYang05" /></a>
<a href="https://github.com/MaverickJohn026" title="MaverickJohn026"><img src="docs/assets/readme/contributors/MaverickJohn026.svg" width="44" height="44" alt="MaverickJohn026" /></a>
<a href="https://github.com/marlondecol" title="Marlon Luís de Col (marlondecol)"><img src="docs/assets/readme/contributors/marlondecol.svg" width="44" height="44" alt="marlondecol" /></a>
</p>

Join the [Simpleafy community on Discord](https://github.com/AllenYolk/simpleafy/discord) to ask questions, get help with a stubborn build, show what you're writing, and vote on what gets built next. It's free and open to everyone. Prefer GitHub? Report a bug or request a feature in [GitHub Issues](https://github.com/AllenYolk/simpleafy/issues).

Simpleafy collects no telemetry, so nobody knows who uses it until you say so. Writing your thesis or your lab's papers with it? Say hello in [Who's using Simpleafy?](https://github.com/AllenYolk/simpleafy/discussions/502).

Simpleafy is built by [Prajwal Murthy](https://github.com/prajwal-svm) and contributors. Contributions to code, templates, documentation, and feedback are welcome. Read the [contributing guide](CONTRIBUTING.md) to take part.

⭐ Help us reach more researchers and developers and grow the Simpleafy community. [Star this repo](https://github.com/AllenYolk/simpleafy)!

## Cite Simpleafy

<details>
<summary>Copy the BibTeX entry</summary>

```bibtex
@software{oleafly,
  author  = {Venkateshmurthy, Prajwal S. and {The Simpleafy contributors}},
  title   = {Simpleafy: a local-first workspace for research writing},
  year    = {2026},
  version = {0.4.14},
  url     = {https://github.com/AllenYolk/simpleafy},
  license = {AGPL-3.0-or-later}
}
```

</details>

[Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [AGPL-3.0-or-later](LICENSE)

## Star history

<a href="https://www.star-history.com/?repos=AllenYolk%2Fsimpleafy&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=AllenYolk/simpleafy&type=date&theme=dark&legend=top-left&sealed_token=aHz2JA-SBvmD73PyT7aCcCqMyAUvCPtidSAAvsQQxR8-1xdB-RZ-oXHKRnqIJUfSICl6Dd3_XPcHgb5Menvk_FfalfMb1GRbJC_TdeTMBVDi3jVUIXBBdovZ4dufhj4JWF3UXptJhw8pGmB6lqQ-X7gDOWu_bkPTQ7k-Q0VeBiq_jNgwRb7RSMgrSb-P" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=AllenYolk/simpleafy&type=date&legend=top-left&sealed_token=aHz2JA-SBvmD73PyT7aCcCqMyAUvCPtidSAAvsQQxR8-1xdB-RZ-oXHKRnqIJUfSICl6Dd3_XPcHgb5Menvk_FfalfMb1GRbJC_TdeTMBVDi3jVUIXBBdovZ4dufhj4JWF3UXptJhw8pGmB6lqQ-X7gDOWu_bkPTQ7k-Q0VeBiq_jNgwRb7RSMgrSb-P" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=AllenYolk/simpleafy&type=date&legend=top-left&sealed_token=aHz2JA-SBvmD73PyT7aCcCqMyAUvCPtidSAAvsQQxR8-1xdB-RZ-oXHKRnqIJUfSICl6Dd3_XPcHgb5Menvk_FfalfMb1GRbJC_TdeTMBVDi3jVUIXBBdovZ4dufhj4JWF3UXptJhw8pGmB6lqQ-X7gDOWu_bkPTQ7k-Q0VeBiq_jNgwRb7RSMgrSb-P" />
 </picture>
</a>
