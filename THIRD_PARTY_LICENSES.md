# Third-Party Licenses

Simpleafy is distributed under the [GNU AGPL v3 or later](LICENSE). It bundles
third-party open-source components, each under its own license, listed below.
The build accepts the licenses listed in `src-tauri/deny.toml`, including
permissive licenses and specifically reviewed licenses such as MPL-2.0.

This file lists the **direct** dependencies Simpleafy ships. Their transitive
dependencies are checked by the automated license policy. The full, authoritative license
text for every JavaScript package is under `node_modules/<pkg>/LICENSE`, and for
every Rust crate under its source in the Cargo registry.

To regenerate a complete, transitive report:

```sh
pnpm licenses list --prod          # JavaScript / frontend
cargo install cargo-about && cargo about generate about.hbs   # Rust / backend
```

---

## Bundled binary

| Component | Purpose | License |
|---|---|---|
| [Tectonic](https://tectonic-typesetting.github.io/) | LaTeX compiler (sidecar) | MIT |
| [latexdiff 1.4.0](https://github.com/ftilmann/latexdiff/releases/tag/1.4.0) | Standalone LaTeX diff generator script (`src-tauri/resources/latexdiff/latexdiff-so`, embeds `Algorithm::Diff 1.15`; uses system Perl on macOS) | GPL-3.0-or-later (`src-tauri/resources/licenses/latexdiff-GPL-3.0.txt`) |
| [Biber 2.17](https://sourceforge.net/projects/biblatex-biber/) | Bibliography backend for biblatex (`tectonic-biber` sidecar, version-pinned to Tectonic’s biblatex). Modified: `scripts/biber/harden-biber.mjs` lists every change, and the Linux ARM64 build also carries upstream commit d9e96171. The app bundle carries the notice, the licence text and a copy of that script in `src-tauri/resources/licenses/` (`biber-NOTICE.md`, `biber-Artistic-2.0.txt`, `biber-hardening.mjs`). | Artistic-2.0, as Biber's own notices and `LICENSE` file state; its CPAN metadata declares the `perl` licence (Artistic-1.0-Perl OR GPL-1.0-or-later) |
| Libraries packed into the Linux ARM64 Biber by `scripts/biber/build-linux.sh` | Perl 5.32 and the CPAN modules in `scripts/biber/cpan-lock.txt`, btparse, libxml2, libxslt, ICU 67, OpenSSL 1.1, libgcrypt, libgpg-error, zlib, bzip2, liblzma, Berkeley DB 5.3, GDBM, libcrypt, libstdc++ | Each under its own license; see the Debian 11 package copyright files |


## Backend (Rust crates)

| Crate | License |
|---|---|
| tauri, tauri-build | Apache-2.0 OR MIT |
| tauri-plugin-shell / -dialog / -updater / -process / -single-instance / -notification | Apache-2.0 OR MIT |
| serde, serde_json | MIT OR Apache-2.0 |
| reqwest | MIT OR Apache-2.0 |
| base64 | MIT OR Apache-2.0 |
| flate2 | MIT OR Apache-2.0 |
| biblatex | MIT OR Apache-2.0 |
| statrs | MIT |
| rapidfuzz | MIT |
| zip | MIT |
| agent-client-protocol, agent-client-protocol-schema | Apache-2.0 |
| harper-core | Apache-2.0 |
| lopdf, pdf-extract | MIT |
| fancy-regex | MIT |
| dom_query | MIT |
| encoding_rs | (Apache-2.0 OR MIT) AND BSD-3-Clause |
| notify-rust | MIT OR Apache-2.0 |
| rpassword | Apache-2.0 |
| similar | Apache-2.0 |
| toml_edit, roxmltree | MIT OR Apache-2.0 |
| anstream, anstyle | MIT OR Apache-2.0 |

## Frontend (JavaScript / npm, bundled into the app)

| Package | License |
|---|---|
| @ai-sdk/anthropic, @ai-sdk/openai, @ai-sdk/react, ai | Apache-2.0 |
| @tauri-apps/api | Apache-2.0 OR MIT |
| @tauri-apps/plugin-dialog / -process / -shell / -updater | MIT OR Apache-2.0 |
| @codemirror/* (autocomplete, commands, lang-*, language, legacy-modes, lint, search, state, view) | MIT |
| @xterm/xterm, @xterm/addon-fit / -search / -unicode11 / -webgl | MIT |
| @lezer/highlight | MIT |
| @citation-js/core, @citation-js/plugin-bibtex, @citation-js/plugin-csl | MIT |
| @replit/codemirror-vim | MIT |
| @radix-ui/react-context-menu / -select / -slot | MIT |
| react, react-dom | MIT |
| react-markdown, remark-gfm | MIT |
| react-resizable-panels | MIT |
| zustand | MIT |
| zod | MIT |
| katex | MIT |
| mathjax-full | Apache-2.0 |
| xlsx (SheetJS) | Apache-2.0 |
| harper.js | Apache-2.0 |
| hunspell-asm | MIT |
| pdfjs-dist | Apache-2.0 |
| class-variance-authority | Apache-2.0 |
| clsx, tailwind-merge, cmdk | MIT |
| canvas-confetti | ISC |
| lucide-react | ISC |

## Fonts

| Font | Where | License |
|---|---|---|
| KaTeX fonts | math rendering (via `katex`) | MIT |
| Geist | UI typeface | SIL Open Font License 1.1 |

## Bundled data

| Data | Where | License |
|---|---|---|
| [unimathsymbols.txt](http://milde.users.sourceforge.net/LUCR/Math/), © 2011 Günter Milde | `public/latex-intelligence/unimath.json`, a modified form of that file | LPPL 1.3+ |
| [LaTeX Workshop](https://github.com/James-Yu/LaTeX-Workshop), © James Yu | compile-log parsers ported to TypeScript in `packages/latex/src/compile-log/` | MIT |
| [LaTeX Workshop](https://github.com/James-Yu/LaTeX-Workshop), © James Yu | the math `@` shortcuts in `src/features/snippets/packs/builtin-latex-at.json`, taken from its `data/at-suggestions.json` | MIT |
| [Citation Style Language styles](https://github.com/citation-style-language/styles) | eight bundled styles through Citation.js and `src/assets/csl/` | CC BY-SA 3.0 |
| [llama.cpp icon](https://github.com/ggml-org/llama-brand), © ggml-org | the llama.cpp provider logo in `src/components/settings/IntegrationBrandIcons.tsx`, drawn in one colour | CC BY-NC 4.0, with ggml-org's [permission](https://github.com/ggml-org/llama-brand/blob/master/BRAND-USAGE.md) to ship the mark in software that refers to llama.cpp |

The LaTeX completion catalogs in `public/latex-intelligence` are generated by
`scripts/latex-corpus-build.mjs`, which reads each package's own source from a
TeX Live installation. They are our own output; `manifest.json` records the TeX
Live release they were built from.

## Adapted text

| Source | Where | License |
|---|---|---|
| [OpenResearch](https://github.com/alphaXiv/OpenResearch), Copyright (c) 2026 alphaXiv | ideas in the bundled `simpleafy-experiment-loop` and `simpleafy-literature-sweep` skills (`src-tauri/resources/skills/`) | MIT |

The skills are written in our own words. The MIT notice for OpenResearch:

```
MIT License

Copyright (c) 2026 alphaXiv

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

Attribution and upstream hard-fork notices for Simpleafy are in [NOTICE](NOTICE). If you redistribute Simpleafy or a derivative, retain this file and [NOTICE](NOTICE) per the terms of AGPL-3.0-or-later and each component's license.
