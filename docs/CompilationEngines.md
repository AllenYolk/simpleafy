# Compilation engines

Compilation is selected by a `DocumentEngine` descriptor. Frontend controls
consume the descriptor's capabilities instead of guessing from filename
extensions. Rust owns process execution, artifact paths, diagnostics, and
engine-specific policy.

There are two engines, and both of them are LaTeX:
[Tectonic](#latex), the sidecar that ships with the app, and
[latexmk](#latexmk-system-tex-compatibility), which drives a TeX distribution
you install yourself. A project picks one in the compile menu, and the choice
is stored in `project.json`.

## Settings → Engines

Choose the default for **new projects** here. Use the **Compile** menu to
change the current project. If latexmk becomes unavailable, its saved selection
stays visible. Setting up TeX leaves the default unchanged.

- **TeX environment** shows the active distribution and checks LuaLaTeX for
  accessible export. Open **Manage distributions** to change the selection
  or maintain TinyTeX. You can leave the page during installation and return
  from the latexmk row to check progress or retry a failed download.
- **TeX environment → Manage packages** searches the active distribution's
  packages. Tectonic manages its own bundle.
- **LaTeX tools → latexdiff** controls how Diff PDF marks text and equations.
  The project's engine compiles the resulting source.

Resetting Engines restores the new-project default and latexdiff preferences.
It leaves project settings, the selected distribution and installed packages intact.

## LaTeX

- Default engine: bundled Tectonic sidecar.
- Supports multi-file projects, images, bibliography files, SyncTeX, and
  cached/offline compilation when packages are available.
- **First compile:** Tectonic downloads files from its TeX package bundle as a
  document asks for them, and it fetches the names on a `.prefetch` list in its
  cache in bulk. Before the first online compile, Simpleafy writes that list from
  `crates/simpleafy-core/resources/tectonic-prefetch.txt`, unless the cache
  already has one. To regenerate that file, cold-compile a set of documents
  with a fresh `TECTONIC_CACHE_DIR` for each one, then run
  `node scripts/tectonic-prefetch-list.mjs <cache dirs> > crates/simpleafy-core/resources/tectonic-prefetch.txt`.
- The bundle comes from Simpleafy's mirror. If the mirror fails, even on a warm
  cache, Simpleafy compiles again against the upstream bundle and says so in the
  log. In offline mode, a file that isn't cached yet gets its own message, which
  names the file when the log does.
- **Which document compiles:** a `% !TEX root` comment in the open file wins.
  Otherwise, with Follow the open file chosen under Compile target in the
  compile menu (the default), an open `.tex` file with its own `\documentclass`
  and `\begin{document}` compiles by itself, and a file that another document
  includes compiles that document. The include check uses the compilation units
  in [architecture.md](architecture.md#compilation-units), so it needs two or
  more documents in the project. When several documents include the file, the
  main document wins, then the last document you had open. `standalone` and
  `subfiles` classes count as parts, so a figure or a subfile compiles the main
  document. While a non-LaTeX file such as a `.bib` is open, the last document
  stays the target until its tab closes. Always the main document keeps only
  the `% !TEX root` rule. The choice is saved on this computer and exported in
  the settings file as `engine.compile.followOpenFile`. The code is in
  `src/lib/tex-root.ts`.
- For a main document in a subfolder, Tectonic searches that folder first and
  latexmk runs from it when more of the document's references exist only there
  than from the project root. Library projects and linked folders work the same
  way, and `../` references count as long as they stay inside the project.
- **biblatex / Biber:** Tectonic's bundle ships biblatex 3.17, which requires
  Biber 2.17. Simpleafy packages a pinned `tectonic-biber` sidecar (see
  `scripts/fetch-biber.sh`) and puts its directory on `PATH` for the compile
  child. Tectonic starts in a scratch folder rather than the project, because it
  looks for `./tectonic-biber` in its working directory before it reads `PATH`.
  The fetch step also patches the Perl inside Biber
  (`scripts/biber/harden-biber.mjs`), because Biber takes options and code-like
  text from what the document writes. **Primary path:** Tectonic discovers `tectonic-biber` mid-build and
  runs it itself. **Recovery path:** if a `.bcf` is left without a usable
  `.bbl` (PATH miss, mid-build tool failure), Simpleafy runs the same sidecar via
  the supervised process helper (timeout + cancel) and re-typesets once. This
  avoids GUI `PATH` misses and system-Biber version skew.
- Compile logs are normalized into editor diagnostics. Incomplete bibliography
  steps surface as `[Simpleafy]` notes distinguishing “Biber not found” from
  “Biber/biblatex version mismatch”.
- On Tectonic and latexmk, a shipped `<main>.bbl` is used only when the project
  has no `.bib` file and the preamble doesn't use biblatex, and the log says so.
  The job name is `_simpleafy_entry`, so a bibliography named with `\jobname` isn't
  found and the compile warns.
- TeX leaves out a character its font has no glyph for and still reports
  success, so a document can compile with its text gone. The log parser turns
  those lines into one warning, and a successful compile with that warning
  shows a notice once per project. Stray text in `nullfont`, which comes from
  TikZ pictures, doesn't count. On XeTeX the warning lists an `xeCJK` setup for
  the scripts it found, using fonts in the Tectonic bundle: `bsmi00lp.ttf` for
  Traditional Chinese, `gbsn00lp.ttf` for Simplified, `ipaexm.ttf` for Japanese
  and `UnBatang.ttf` for Korean. Fandol is not offered because it lacks common
  Traditional characters such as 裡. `CJKutf8` and `CJK` only work on pdfLaTeX,
  so a project that loads them on the built-in engine is also offered that
  switch.
- **Font defaults:** Tectonic compiles write `<build>/tex-defaults` and search
  it after the project, so project files win. It holds `TU` font definitions for
  Times, Helvetica, Courier, Palatino, Bookman, New Century Schoolbook and Avant
  Garde that point to TeX Gyre, which would otherwise fall back to Latin Modern.
  It also holds a `ctexopts.cfg` that makes Fandol the `ctex` default, so a
  document that sets no `fontset` gets Fandol on every system. A document that
  wants Apple fonts sets `fontset=mac`.
- **T1 encoding:** `\usepackage[T1]{fontenc}` breaks typed accents and symbols
  on a Unicode engine, so the generated entry file carries a hook that keeps
  such a document on `TU`. If the default roman, sans or mono family has a T1
  definition and no `TU` one, the document goes back to T1, the log gets
  `[Simpleafy] T1 font encoding kept`, and the compile warns with a guarded
  `fontenc` line to paste in. A later `\fontfamily` switch to a T1-only family
  uses T1 for that family. Offline compiles skip this hook and `tex-defaults`.
- Optional LuaLaTeX support can prepare and verify tagged PDF output for
  accessibility-oriented workflows. It is separate from the default Tectonic
  path.
- Import scan (`@simpleafy/latex` `scanImportCompatibility`) flags the
  requirements of projects written for other LaTeX setups (biblatex, minted,
  glossaries, shell-escape, fonts) when a project is opened. The same taxonomy
  (`IMPORT_COMPAT_CATALOG`) drives the compile-failure classifier
  (`classifyCompileFailure`) and the engine-picker modal, so every surface
  describes a gap in the same words.
- Some findings come only from a failed compile, because nothing in the source
  predicts them: a class that pins hyperref's `pdftex` driver, an EPS figure
  the bundled engine cannot place, a `.sty` or `.cls` the bundled TeX bundle
  does not carry, and a failed bundle download. `importCompatAction` names the
  one fix each entry offers: switch to pdfLaTeX on system TeX and recompile,
  switch and then install the package, or just compile again. A failed download
  is reported on its own, never as a missing package.

## latexmk (system TeX compatibility)

Projects that need tools Tectonic does not orchestrate, including `minted`
(shell-escape + Pygments), `glossaries`/`makeidx` (external index runs),
`pythontex`, and shell-escape-heavy publisher classes, can pin the `latexmk`
engine instead. It drives a **system TeX distribution** (MacTeX, TeX Live,
MiKTeX, or TinyTeX) via `latexmk` while preserving Simpleafy's artifact layout.

- Detection is shared by the app and `simpleafy`
  (`crates/simpleafy-core/src/tex_distro.rs`). A folder from a standard location
  such as `~/texlive/<year>`, from `PATH`, or from a generic location such as
  Homebrew's is ordered first only when it contains `latexmk`, pdfLaTeX,
  XeLaTeX, LuaLaTeX, `kpsewhich`, and Biber. Managed TinyTeX under
  `~/.simpleafy/tinytex` and user TinyTeX installations follow. On a Windows
  profile whose path isn't plain ASCII, managed TinyTeX and the Biber unpack
  folder live in `%ProgramData%\Simpleafy-<hash>` instead. Symlinks into TinyTeX
  remain in the TinyTeX tier. The same ordered list feeds tool lookup, Settings,
  and the compile child's `PATH`. The app also reads the login shell's `PATH`
  and, on Windows, the `Path` values in the registry.
- **TeX environment → Manage distributions** marks the distribution `latexmk` runs from as
  **In use**. **Use for compiles** saves another distribution's folder as
  `tex_distribution` in `config.json`, which `simpleafy` also reads, and that
  folder goes first while it still holds TeX tools. **Automatic** clears the
  choice.
- MiKTeX needs a Perl on `PATH` to run `latexmk`. Without one, MiKTeX moves
  behind every other distribution, so TinyTeX takes over if it is there. With
  nothing else to use, the compile stops with `tex.latexmk_needs_perl`, and
  Settings shows "latexmk needs Perl".
- The app checks the setup before it starts `latexmk`. With no TeX, or a TeX
  that has no `latexmk`, the compile stops with a setup error. Choosing a
  latexmk compiler in that state opens the engine picker with the TinyTeX offer,
  and a compile shows **Download and use TinyTeX** next to **Use Tectonic**. The
  compile runs again once TinyTeX is installed. A missing compiler or Biber gets
  its own error. These errors name the install command when Simpleafy knows the
  distribution: `tlmgr install`, `sudo tlmgr install` on MacTeX, and `apt`, `dnf`
  or `pacman` for TeX from Linux packages.
- On macOS, TeX Live's Biber and the one in managed TinyTeX are universal
  binaries. Their PAR::Packer loader calls `lipo -extract_family` every time
  Biber starts. Recent Xcode's lipo rejects that flag, and a Mac without
  developer tools has no lipo at all, so Biber exits before it reads anything.
  Before a `latexmk` compile, Simpleafy copies the slice for the Mac's CPU out of
  the universal file into `~/.simpleafy/assets/biber/<fingerprint>/bin` (the same
  bytes `lipo -thin` would write) and puts that folder first on the child's
  `PATH`. The copy sits in that Biber's unpack folder, so pruning deletes it
  once TeX Live replaces the Biber. `simpleafy` does the same for its `latexmk`
  runs. The in-app terminal puts the folder first on `PATH` and, unless you set
  `LATEXMKRCSYS` yourself, points it at a small rc file that names the copy.
- The TeX engine is set by "Compiler (this project)" in the compile menu,
  which saves the choice as `tex_flavor` in `project.json`. With Auto, the
  source decides: a `% !TeX program = xelatex|lualatex|pdflatex|uplatex|platex`
  magic comment wins, and `% !TeX TS-program` and `% !TeX engine` count the same
  way. Japanese classes come next: `jsarticle`, `jsbook` and
  `jsreport` use pLaTeX, or upLaTeX with the `uplatex` option, the `uj*`
  classes and `jlreq` use upLaTeX, and the `ltj*` classes or `luatexja` use
  LuaLaTeX. The `ctex` classes and package and `xeCJK` use XeLaTeX. For Korean,
  `luatexko` uses LuaLaTeX, while `xetexko` and the Hangul and Hanja font
  commands such as `\setmainhangulfont` use XeLaTeX. `kotex` alone stays on
  pdfLaTeX. fontspec / polyglossia / unicode-math / `\setmainfont` force
  XeLaTeX. If the main file doesn't settle it, a `latexmkrc` or `.latexmkrc` in
  the document's folder or the project root can: Simpleafy reads `$pdf_mode`,
  `$latex` and `$pdflatex` as text and never runs the file. After that it
  follows the preamble into `\input` files and local classes and packages, two
  levels deep, and leaves alone any file that branches on the engine. Everything
  else uses pdfLaTeX. The rules live in `simpleafy-core` (`project_tex_flavor`), so
  `simpleafy` picks the same compiler. A pinned compiler wins over all of this.
  When the project's `latexmkrc` or `% !TEX program` line asks for another
  one, a failed compile says so.
- upLaTeX and pLaTeX run through latexmk's DVI route (`-pdfdvi`) with
  `dvipdfmx`, `upbibtex` or `pbibtex`, and `upmendex` or `mendex`. These
  settings live in Simpleafy's own rc file (see below). If the compiler or
  `dvipdfmx` is missing next to latexmk, the compile stops. When
  Simpleafy can write to that distribution, as with managed TinyTeX or a TeX Live
  whose `tlpkg` folder is writable, the failed compile offers
  **Install Japanese support (about 450 MB)**. That installs
  `collection-langjapanese`, plus `upmendex` for upLaTeX, and compiles again.
  Elsewhere the error is `tex.japanese_compiler_missing_command`, which names
  the install command for that distribution, or
  `tex.japanese_compiler_missing` when Simpleafy doesn't know one.
- Before each latexmk run, Simpleafy writes its own rc file into the build
  folder and loads it with `-r`: `.simpleafy-latexmkrc`, or
  `.simpleafy-uplatex-latexmkrc` and `.simpleafy-platex-latexmkrc`, which add the
  DVI settings above. A file's name decides its content, so two builds sharing
  a folder never rewrite each other's settings. The rules come from
  `crates/simpleafy-core/resources/latexmk/simpleafy.latexmkrc`. No Perl goes on
  the command line. On Windows, TeX Live's `latexmk.exe` passes its command
  line to Perl as raw text. When `TEXLIVE_WINDOWS_TRY_EXTERNAL_PERL` is 1,
  which install-tl sets if it finds a Perl at install time (TinyTeX's portable
  install doesn't), runscript runs the first `perl.exe` on PATH. An MSYS or
  Cygwin Perl, such as the one in Git for Windows, turns `\\` into `\` there,
  which broke every compile (#452). TeX Live's own Perl keeps the pair. The
  `latexmk-windows` CI job builds real documents under both. The rules build the `makeindex` route of `glossaries`,
  including `order=letter`, `nomencl` lists, and `glossaries-extra` record
  glossaries with `bib2gls`. bib2gls runs for the resources
  `\GlsXtrLoadResources` writes, which are named after the job, and runs again
  when a chapter's `\gls` use changes. Glossaries and nomenclature use the flavor's
  indexer, so upLaTeX gets `upmendex`. `xindy` and lists added with
  `\newglossary` are not built, and the compile warns when one is missing from
  the PDF. If bib2gls can't start Java, the error says so.
- On Windows, an argument Simpleafy passes to a compiler or converter, other than
  a `.bat` or `.cmd` script, goes out in double quotes when it has `'`, `[`,
  `]`, `{`, `}`, `*` or `?` and no space. A Perl that parses its command line the
  MSYS way would otherwise read `'` as a quote and `[...]` as a pattern.
- When latexmk stops before LaTeX starts, the error card shows latexmk's own
  message (`tex.latexmk_stopped`), and the `runscript.tlu` line that TeX Live
  adds on Windows is left out.
- Simpleafy pins its managed TinyTeX to a monthly release, but tlmgr talks to the
  live repository. Once the repository's infrastructure moves on, tlmgr refuses
  every install until it updates itself, and on Windows it can still exit with
  code 0. Simpleafy looks for that message in tlmgr's output, runs `tlmgr update
  --self` for the TinyTeX it manages, and repeats the install once. A system TeX
  Live or a TinyTeX you installed yourself is yours to update, so there the
  error names the command to run.
- The TeX Live that Debian, Ubuntu and Fedora package is managed with `apt` or
  `dnf`, so Simpleafy doesn't add packages to it. It spots that `tlmgr` by reading
  the script. Settings says which manager to use, and a missing package gets a
  notice with an `apt-file` or `dnf` hint, plus a TinyTeX offer when the TeX is
  incomplete. Once `tlmgr init-usertree` has given Debian or Ubuntu a package
  database in `~/texmf`, Simpleafy uses `tlmgr` in user mode there.
- Arbitrary TeX shell commands are blocked by default. A user can explicitly
  allow them for one trusted project on one computer. The setting is never
  inferred from source, imported, exported, committed to Git, or stored in
  `project.json`. The local grant is bound to the project directory's
  filesystem identity, so copies and recreated project IDs require fresh
  consent. Leaving `latexmk` or deleting the project revokes it.
- Without that consent, system TeX runs with restricted shell escape
  (`-shell-restricted`), not with shell escape switched off entirely. TeX Live
  then permits only the programs on its own allow list in `texmf.cnf`, such as
  `repstopdf`, `extractbb`, `kpsewhich`, and `makeindex`. That is what lets an
  ordinary imported project with EPS figures build on pdfLaTeX, because
  `epstopdf` can convert them during the run. MiKTeX stays at
  `-no-shell-escape`, so EPS figures don't convert during a MiKTeX run. Every
  run without consent also sets `MIKTEX_MIKTEX_CORE_ALLOWEDSHELLCOMMANDS` to
  MiKTeX's default allow list minus `findtexmf`, which covers a MiKTeX install
  Simpleafy doesn't recognize.
- System TeX is not a filesystem sandbox and may read files available to the
  user's account even while shell commands are blocked. A project runs system
  TeX only when someone chose it: the default compile engine in Settings >
  Engines, or the project's own engine choice. An opened folder stays on
  bundled Tectonic until it is trusted.
- Project, user, and system `.latexmkrc` files are disabled because they are
  executable Perl. The only rc file latexmk reads is the one Simpleafy writes
  into the build folder before every run. It replaces a file or a link at that
  path. When local consent is enabled, Simpleafy passes
  `-shell-escape` directly and supervises the resulting process tree. This can
  execute programs with the user's permissions and should be enabled only for
  fully trusted project files.
- PythonTeX uses a Simpleafy-owned three-stage flow (latexmk, the active TeX
  distribution's `pythontex` helper, then latexmk) with bounded output,
  timeout, and cancellation. Unix uses an isolated process group. Windows
  creates the child suspended, assigns it to a kill-on-close Job Object, and
  resumes it only after containment succeeds. It is available only with the
  same explicit local consent.
- latexmk runs the *real* main document with `-jobname=_simpleafy_entry`, so all
  artifact paths (PDF, log, SyncTeX) match the Tectonic layout and the preview,
  log pane, and SyncTeX work unchanged.
- TinyTeX can be installed on demand (Settings → Engines → TeX environment
  or the engine-picker modal). The installer checks free disk
  space first, reports phased progress (download / unpack / packages), resumes
  interrupted downloads across launches, and intercepts app quit while
  running. A download can be cancelled. It tries the pinned GitHub asset, then
  Simpleafy's mirror, and a source that stalls for 60 seconds counts as failed. On
  Linux, TinyTeX runs on the system Perl, so the installer checks for Perl and
  the modules TinyTeX loads before it downloads anything, and a partial Perl
  gets a message to install the full `perl` package. Settings shows **Update**
  when the managed TinyTeX doesn't match the release this version of Simpleafy
  pins. Before extraction the installer verifies the pinned archive byte length
  and SHA-256, then validates the exact reviewed member count, expanded size,
  member type and path manifest, duplicate-path policy, and confined symlink
  topology for the current platform. No member is written before that
  preflight succeeds.
- Package lookups ask the local TeX Live database first and only fall back to
  the remote repository when the local answer is empty. A local release older
  than the remote one makes `tlmgr` refuse a remote query or an install
  outright. Simpleafy then repeats the operation against that release's final
  snapshot in the TeX Live historic archive (`<year>/tlnet-final`). If that
  fails too, the error names both years instead of showing an empty result, and
  on managed TinyTeX it points to the update in Settings.
- A remote lookup that fails, or answers with something that is not JSON, is
  reported as a repository failure. It is never reported as a package TeX Live
  does not carry: that wording sends people back to their template for a file
  the mirror never answered about.
- When the system TeX tree is read only, an install retries in the personal
  tree. Its location comes from the active distribution
  (`kpsewhich --var-value=TEXMFHOME`), which answers `~/Library/texmf` on
  MacTeX and `~/texmf` on plain TeX Live, so the path is never guessed. If that
  tree has no package database yet, `tlmgr init-usertree` creates one first, and
  a failure there is reported as its own error. The result says where the
  packages landed.
- Settings reads both databases. The system list and
  `tlmgr --usermode list --only-installed` are merged, each row says which tree
  holds the package, and a removal goes to the tree the package came from.
- A package operation holds the compile locks while it runs, so the whole flow
  (search, tree setup, install, re-read) is capped at 15 minutes. Past that it
  is stopped and the error says so, instead of chaining per-command timeouts
  into most of an hour.
- On Windows, TeX Live installs `tlmgr` as `tlmgr.bat`, which `CreateProcessW`
  cannot start, so those calls go through `cmd.exe /D /V:OFF /C` with the path
  and every argument quoted. `/D` skips any AutoRun command and `/V:OFF` turns
  off delayed expansion, so an ambient shell setting cannot change what runs.

## Why `project.json` matters

`project.json` is the project's **portable contract**, and it is the reason two
people opening the same Simpleafy project see the same output:

- `engine` pins how the project compiles (`xetex` = bundled Tectonic,
  `latexmk` = system TeX). A coauthor who clones the project compiles with the
  same engine automatically. The choice never lives only in one person's
  app settings. The Settings default is written into each project when it is
  created: a blank project, a template, an import (ZIP, folder, arXiv or
  GitHub), a converted document or a research project. An opened folder with
  no engine of its own follows the default once it is trusted. An imported
  project that pins pdfLaTeX, XeLaTeX, LuaLaTeX, upLaTeX or pLaTeX keeps that compiler when it
  lands on latexmk.
- `tex` (written when a project switches to latexmk or is created on it) records the TeX
  distribution and the `tlmgr` package versions present when the pin was made
  and fills the `package-lock.json` role. On open, coauthors are prompted to install
  missing pinned packages, and a distribution mismatch (e.g. pinned
  "TeX Live 2025", local "MacTeX 2024") gets a heads-up that rendering may
  differ.
- Permission to execute TeX shell commands is intentionally *not* part of this
  portable contract. Each computer requires a separate, explicit trust decision.
- `main_doc`, `name`, `color`, and export history ride along too.

It lives at the project **root** (not under `.simpleafy/`) precisely so that git
and ZIP export carry it: the app-internal `.simpleafy/` directory is gitignored
and skipped by exports by design. Do not move engine or pin data into
`.simpleafy/` because coauthors would silently stop receiving it.

Every successful compile also writes a small provenance record to
`.simpleafy/builds/` (engine, distribution, lockfile hash, and output fingerprint,
local-only, pruned to the last 20) so "my coauthor's bibliography looks
different" is a diagnosable question. Compare the two machines' latest build
records.
- **Supervised PATH:** every supervised compile child gets TeX-related
  directories and the sidecar directory prepended to `PATH`. Directories are
  only added when they exist on disk.
- **Time limits:** a compile gets 5 minutes. Each download line from Tectonic
  starts the count again, up to 30 minutes in all, or the limit itself when that
  is longer.
- **Linux aarch64:** upstream has no Biber 2.17 binary, so
  `scripts/biber/build-linux.sh` builds the one Simpleafy ships.

## Sidecar and supply-chain policy

- Tectonic, Biber and TexLab versions are pinned by manifests or release
  metadata.
- Fetch scripts and runtime installers verify SHA-256 before extraction and
  reject unexpected archive members. TinyTeX pins a canonical manifest naming
  the upstream assets it accepts: Windows x64, a universal macOS archive,
  Linux x64, and Linux ARM64. Those names describe TinyTeX's own downloads,
  not Simpleafy's build targets. Simpleafy releases macOS for Apple Silicon and
  Intel, alongside Windows x64, Linux x64, and Linux ARM64.
- Language servers are not Tauri external binaries. TexLab downloads only
  after the user agrees, and the prompt shows its license.

## Engineering anchors

- `src-tauri/src/document_engine.rs`: descriptors and dispatch.
- `crates/simpleafy-core/src/tex_distro.rs`, `tex_flavor.rs`, `detect.rs` and
  `compile_limit.rs`: TeX detection, setup errors, the Auto compiler rules and
  compile time limits.
- `src-tauri/src/latex_engine.rs`: optional tagged LaTeX path.
- `scripts/fetch-tectonic.sh`, `scripts/fetch-biber.sh`, and
  `scripts/fetch-language-servers.mjs`: pinned acquisition.
- `docs/language-server-toolchain.md`: language-server distribution policy.
