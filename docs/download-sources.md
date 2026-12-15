# Fonts, dictionaries and TeX downloads

In **Settings → Downloads → Fonts**, download a family and choose **Add to project** to include it with a paper.

For spelling, turn on **Spellcheck** in **Settings → General**. Choose a language under **Spelling dictionary** to download it. Review or remove downloaded packs under **Downloads → Dictionaries**.

## Compile offline

Compile the paper once while connected so Tectonic can fetch the files it needs. Then turn on **Settings → General → Offline mode** and compile again. If the log names a missing package, turn off Offline mode and repeat the build online.

A [latexmk build](CompilationEngines.md) uses your local TeX installation. Install missing packages in that distribution.

## Choose a download source

Under **Settings → Downloads → Sources**, choose **Where downloads come from**.

| Setting | Effect |
| --- | --- |
| Simpleafy mirror first | The default uses the hosts supplied with each download. |
| Original hosts | Uses the same original addresses in this build. |
| Your own mirror | Enter an HTTPS base address and click **Save**. Simpleafy tries matching mirror paths for TinyTeX, TexLab and the Tectonic bundle before the original addresses. |

A host that fails moves to the end of the list for up to an hour. Dictionary downloads and AI connections use their own addresses.

## Install TeX Live packages

Under **TeX package repository**, choose **Nearest CTAN mirror** or **A specific repository**. For a specific repository, enter its HTTPS address ending in `/systems/texlive/tlnet` and click **Save**.

Simpleafy's TinyTeX uses this selection. An existing TeX Live installation keeps its configured repository unless you enter a specific address. Simpleafy passes the address to `tlmgr` for the current operation.

## A setting is locked

An environment variable overrides the saved preference. Change it in the environment that starts Simpleafy, then relaunch the app.

| Variable | Value |
| --- | --- |
| `SIMPLEAFY_DOWNLOAD_MIRROR` | `automatic`, `original` or an HTTPS mirror base URL |
| `SIMPLEAFY_TEX_REPOSITORY` | An HTTPS TeX Live repository URL |
| `SIMPLEAFY_TEX_BUNDLE_URL` | Tectonic V1 bundle URL. V2 reads `doc.bundle` in `Tectonic.toml`. |

[User guide](README.md) · [Compilation](CompilationEngines.md) · [Proofreading](Editor.md#proofreading)
