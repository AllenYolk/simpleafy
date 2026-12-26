# Fonts, dictionaries and TeX downloads

In **Settings → Downloads → Fonts**, download a family and choose **Add to project** to include it with a paper.

For spelling, turn on **Spellcheck** in **Settings → General**. Choose a language under **Spelling dictionary** to download it. Review or remove downloaded packs under **Downloads → Dictionaries**.

## Compile offline

Compile the paper once while connected so Tectonic can fetch the files it needs. Then turn on **Settings → General → Offline mode** and compile again. If the log names a missing package, turn off Offline mode and repeat the build online.

A [latexmk build](CompilationEngines.md) uses your local TeX installation. Install missing packages in that distribution.

## Choose a download source

Under **Settings → Downloads → Sources**, choose **Where downloads come from**. The interface mentions a Simpleafy mirror, but this build has no built-in mirror. Both preset choices use the original hosts.

| Setting | Effect |
| --- | --- |
| Simpleafy mirror first | The default uses the hosts supplied with each download. |
| Original hosts | Uses the same original addresses in this build. |
| Your own mirror | Enter an HTTPS base address and click **Save**. Simpleafy tries matching mirror paths for TinyTeX, TexLab and the Tectonic bundle before the original addresses. |

A host that fails moves to the end of the list for up to an hour. Dictionary downloads and AI connections use their own addresses.

## Proxy

Simpleafy uses `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` and `NO_PROXY` (either spelling) for its own downloads and connections, and for the compiler programs and package tools it starts. It reads them from the environment it starts with, and from your login shell when it starts without one, as it does from Finder, the Dock or `open`. Export them in your shell profile, then relaunch the app.

A proxy set only in System Settings → Network is not used, and Simpleafy's own connections can't use a SOCKS proxy. Addresses on this computer (`127.0.0.1`, `localhost`, `::1`) always connect directly.

External CLI agents manage their own connections. Check the agent’s network settings separately.

## Install TeX Live packages

Under **TeX package repository**, choose **Nearest CTAN mirror** or **A specific repository**. For a specific repository, enter its HTTPS address ending in `/systems/texlive/tlnet` and click **Save**.

Simpleafy's TinyTeX uses this selection. An existing TeX Live installation keeps its configured repository unless you enter a specific address. Simpleafy passes the address to `tlmgr` for the current operation.

## A setting is locked

An environment variable overrides the saved preference. Simpleafy reads it from the environment it starts with, and from your login shell when it starts without one, as it does from Finder, the Dock or `open`. Export it in your shell profile, then relaunch the app. The variable the app starts with wins over the profile.

| Variable | Value |
| --- | --- |
| `SIMPLEAFY_DOWNLOAD_MIRROR` | `automatic`, `original` or an HTTPS mirror base URL |
| `SIMPLEAFY_TEX_REPOSITORY` | An HTTPS TeX Live repository URL |
| `SIMPLEAFY_TEX_BUNDLE_URL` | Tectonic V1 bundle URL. V2 reads `doc.bundle` in `Tectonic.toml`. |

[User guide](README.md) · [Compilation](CompilationEngines.md) · [Proofreading](Editor.md#proofreading)
