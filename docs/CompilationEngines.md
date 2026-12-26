# Compile a manuscript

Press ⌘Enter or click **Compile**. To rebuild after you pause typing, open **Compile options** beside the button and turn on **Auto compile**. Use **Stop compilation** to cancel a running build.

## Choose the main document

Right-click the root `.tex` file in the Explorer and choose **Set as main document**, or use **Compile options → Change main document…**.

Under **Compile target**, choose how to handle other open files.

- **Follow the open file** is the default. A complete document with `\documentclass` and `\begin{document}` builds on its own. Simpleafy looks for a parent document for chapters, `subfiles` and `standalone` files. If it cannot identify one, it uses the project main document.
- **Always the main document** keeps the selected main file as the target when you open a second paper.

A valid `% !TEX root` comment in the active file takes priority in both modes. For example, if `main.tex` includes `sections/results.tex`, put this on the first line of `sections/results.tex`.

```tex
% !TEX root = ../main.tex
```

The path starts in the chapter's folder and must point to a LaTeX file inside the project. A **TEX root** warning means the target is missing or invalid. Simpleafy falls back to the saved main document.

## Choose a compiler

Open **Compile options → Compiler (this project)**. Set the default for new projects in **Settings → Engines**.

| Choice | When to use it |
| --- | --- |
| Tectonic V1 (single file) | Start with a root `.tex` file. It can include chapters with `\input` or `\include`. |
| Tectonic V2 (Tectonic.toml) | Build a PDF profile defined in the project's `Tectonic.toml`. |
| Auto | Use latexmk and let the source select the compiler. |
| pdfLaTeX | Use a template that requires pdfLaTeX. |
| XeLaTeX or LuaLaTeX | Use `fontspec` with fonts installed on your Mac. |

### Use the bundled Tectonic compiler

Tectonic downloads TeX files on first use and caches them for later builds. Compile once while connected before you turn on **Settings → General → Offline mode**. See [Download sources](download-sources.md) for mirrors and offline builds.

A root `Tectonic.toml` selects V2 automatically for Tectonic projects unless you chose V1. The manifest needs `bundle` under `[doc]` and a named `[[output]]` with `type = "pdf"`. Simpleafy builds the PDF output named `default` or the first PDF output if there is no default. It searches `src/` and `doc.extra_paths`.

### Use a local TeX distribution

1. Open **Settings → Engines → TeX environment… → Manage distributions**.
2. Select an installation with **Use for compiles**, point **Choose a TeX folder** at its `bin` directory or install TinyTeX.
3. In a trusted project, choose **Auto** or a specific system compiler. Press ⌘Enter.

**Auto** reads a directive such as `% !TEX program = lualatex` near the top of the main file. It also checks document classes and packages, including Japanese classes that need upLaTeX or pLaTeX. An explicit compiler choice overrides detection.

## Fix a failed build

Select **Failed** in either preview, or focus it and press Enter or Space. Simpleafy jumps to the first error it can locate in the current project. If the target changed or the location cannot be opened, **Logs** shows the build report.

- **Missing package**. For Tectonic, turn off Offline mode and retry. For latexmk, use **Find and install** on the error or **Manage packages…** in **TeX environment…**. For a publisher's custom `.cls` or `.sty` file, copy it into the project.
- **Missing characters**. Choose a font that contains the characters. For Chinese text with XeLaTeX, load `xeCJK` and set a CJK font.
- **Unresolved citations**. Check the key and the [bibliography path](Citations.md). After changing bibliography styles, use **Compile options → Recompile from scratch** to clear old intermediate files.
- **Shell escape required**. For a latexmk build that runs scripts, review the commands before clicking **Allow external commands**. This permission applies to the project on this Mac. An exported ZIP leaves it behind.

[User guide](README.md) · [PDF preview](PDFPreview.md) · [Troubleshooting](features.md) · [Command line](cli.md)
