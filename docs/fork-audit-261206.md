# simpleafy fork 体检（只读，未改上游代码）

- 上游：github.com/Oleafly/Oleafly（硬 fork 上游基线），浅克隆 HEAD `b062026`（2026-12-06）
- 许可：AGPL-3.0-or-later；不改代码、不建远端、不提 PR
- 方法：两个只读子任务分别审计后端/构建与前端/功能耦合；**全部为静态分析，未跑任何 build/test**

## 结论摘要

- 规模：前端 `src` 4,237 文件 / 1,239,403 行（非测试 810,854）；Rust crates 495,881 行；`src-tauri` 384,324 行、839 个 `#[tauri::command]`。
- 可删量：Rust drop 集合约 234,185 行（47%）；前端 Notes 98,851、collab 62,107、i18n 431,814（22 语言）、tools gallery 15,368、cloud 约 5k 行。
- 后端耦合只有两个汇聚点：`simpleafy-cli`（16 个 workspace 依赖，其中 collab/collab-protocol/live/online/forge 5 条指向 drop）与 `src-tauri`（依赖 collab/collab-protocol/ot/online/live/forge/s3，dev-dep 还有 `simpleafy-server`）。core/agent/synctex/net/ot/s3/collab-protocol 零 workspace 依赖。
- 前端耦合只有一个 seam：`src/lib/collab-live-bridge.ts`（465 行）被 48 个非测试文件引用，含 `store/files.ts`、`store/compile.ts`、`editor/CodeMirrorEditor.tsx`、`editor/diff/DiffView.tsx`。桩掉它，collab 的删除就不再跨切面。
- 改名面：约 39,000 处 `simpleafy` 分布在 3,335 个文件；机械替换可行，但 updater pubkey、mirror 域名、ProgID `Simpleafy.{ext}`、`simpleafy-artifact:` scheme、`_simpleafy_entry.tex`、`.simpleafy-latexmkrc` 需人工判断。
- **深度加法的第一刀**：agent 编辑的审阅现在是 revert/redo（`src/components/ai/turns/turn-review-store.ts:248`），不是 hunk 级 accept/reject；真正的 accept/reject 只存在于 `src/components/editor/cm/inline-ai/DiffActionBar.tsx`（选区内联）和 `src/features/collab/suggestions/`（服务端支撑，单人不可用）。你要的「按块审阅」基本要新写。
- 单人维护面：22-job CI（3 OS 真实 app e2e 分片）、10 个 workflow、3 个 vendored crate、6 个 pnpm patch、427k 行 locale。

---

# 后端与构建面

# simpleafy fork-readiness audit — backend + build half

Repo: `work/simpleafy-upstream`, HEAD `b062026` (2026-12-06). 只读审计；结束后 `git status --porcelain` 为空，未写入仓库。
所有数字来自本次实际执行的命令（`wc -l`、`rg -c`、`cargo metadata --no-deps --offline`、`ls`）。

## 1. Crate 清单（`crates/*`，共 24 个包，Rust 共 495,881 行）

| crate | LOC / 文件数 | 作用（来自 Cargo.toml description） | 依赖的 workspace crate | 判定 |
|---|---|---|---|---|
| simpleafy-core | 51,987 / 77 | 项目、路径、构建准备（共享底座） | 无 | **KEEP** — 零 workspace 依赖，是干净的根 |
| simpleafy-cli | 68,171 / 126 | CLI（`simpleafy`） | core, doctools, downloads, forge, history, lint, preflight, research, secrets, collab, collab-protocol, live, online, acp, agent, sandbox | **KEEP 但必须动刀** — 唯一同时拉进 5 个 drop 候选的 keep crate |
| simpleafy-agent | 24,283 / 42 | LLM provider 客户端 + agent 编排 | 无 | **KEEP** — agent runtime，零 workspace 依赖 |
| simpleafy-acp | 8,160 / 21 | Tauri-free 的 Agent Client Protocol 客户端 | core, sandbox | **KEEP** — agent-native 关键面 |
| simpleafy-doctools | 12,435 / 12 | SyncTeX、字数、bib 清理、导出/转换 | core, synctex | **KEEP** — 编译/预览核心 |
| simpleafy-history | 8,257 / 3 | 内容寻址的编译 checkpoint | core | **KEEP** — checkpoints/history 明确保留 |
| simpleafy-synctex | 1,788 / 1 | SyncTeX 解析与正/反向搜索 | 无 | **KEEP** |
| simpleafy-downloads | 6,522 / 5 | 钉版本的 toolchain / Typst / 模板包下载 | core | **KEEP**（toolchain 部分）；模板包部分随 marketplace 一起删 |
| simpleafy-secrets | 1,918 / 7 | 加密密钥库 + 私有文件助手（`keychain` feature） | core | **KEEP** — agent 要存 API key |
| simpleafy-sandbox | 9,399 / 27 | research 命令/运行的进程与文件系统边界（含 bin `simpleafy-sandbox-launch`） | 无 | **KEEP** — agent 执行隔离 |
| simpleafy-research | 45,012 / 69 | research 任务：store、隔离、调度、任务工具、research MCP bridge | core, doctools, agent, sandbox | **UNSURE** — 不碰 drop 集合，但 4.5 万行、含调度器与 MCP bridge，可能超出「单作者」需要 |
| simpleafy-preflight | 15,802 / 42 | 提交前检查 | core | **UNSURE** — 你没列 preflight；含投稿检查，删或留是产品决定 |
| simpleafy-lint | 7,392 / 20 | LaTeX/BibTeX/拼写语法检查（`proofread` 拉 harper-core） | preflight | **UNSURE** — 拼写/语法属 breadth；LaTeX/BibTeX lint 可留 |
| simpleafy-synctex-wasm | 570 / 1 | 浏览器版 SyncTeX（C ABI） | synctex | **DROP-CANDIDATE** — 只服务 `web/` 浏览器应用 |
| simpleafy-collab | 44,126 / 77 | 设备本地协作状态、设备密钥、分享绑定 | collab-protocol, net, ot | **DROP** |
| simpleafy-collab-protocol | 7,168 / 25 | 协作 wire types（app 与 server 共用） | 无 | **DROP** |
| simpleafy-live | 10,852 / 31 | 协作 server / online 项目的 live editing | collab, collab-protocol, core, history, online, ot | **DROP** |
| simpleafy-net | 962 / 3 | live 后端的代理感知 WebSocket 连接器 + 重连退避 | 无 | **DROP** |
| simpleafy-ot | 2,582 / 8 | 文本操作 / OT 通道 / 文本合并 | 无 | **DROP** |
| simpleafy-online | 74,253 / 118 | online LaTeX 服务客户端、会话、Git-bridge 同步 | core, net, ot, secrets | **DROP** |
| simpleafy-forge | 6,371 / 17 | Git 托管账号、token、server API | core, secrets | **DROP** |
| simpleafy-s3 | 421 / 2 | AWS SigV4 签名（app 与 server 共用） | 无 | **DROP** |
| simpleafy-server | 87,450 / 167 | 自托管协作 server | collab(opt), collab-protocol, ot(opt), s3 | **DROP** |

规模信号：drop 集合（server/online/collab/collab-protocol/live/net/ot/forge/s3）= **234,185 行**（占 crates 的 47%）；其余 = 261,696 行。

## 2. 关键依赖边（KEEP → DROP）

- `simpleafy-cli` → `simpleafy-collab`, `simpleafy-collab-protocol`, `simpleafy-live`, `simpleafy-online`, `simpleafy-forge`（5 条，全在 `[dependencies]`）。
- `src-tauri`（package `simpleafy`）→ `simpleafy-collab`, `simpleafy-collab-protocol`, `simpleafy-ot`, `simpleafy-online`, `simpleafy-live`, `simpleafy-forge`, `simpleafy-s3`（非 dev）；dev-dependencies 另有 `simpleafy-server`（`test-support`）。
- `simpleafy-core` / `simpleafy-agent` / `simpleafy-net` / `simpleafy-ot` / `simpleafy-s3` / `simpleafy-collab-protocol`：**零** workspace 依赖。
- `simpleafy-acp` → core, sandbox；`simpleafy-research` → core, doctools, agent, sandbox；`simpleafy-doctools` → core, synctex；`simpleafy-history` → core；`simpleafy-secrets` → core；`simpleafy-preflight` → core；`simpleafy-lint` → preflight；`simpleafy-downloads` → core。**这些 keep crate 一条 drop 边都没有。**
- 反向边只有一条要注意：`simpleafy-live` → `simpleafy-history`（删 live 不影响 history）。

结论：减法难点**不在 core**，而在两个汇聚点 `simpleafy-cli`（含 `src/server` 3,226 行、`src/remote` 5,588、`src/auth` 2,244、`src/daemon` 7,887、`src/install` 905）和 `src-tauri`。

## 3. src-tauri

总量：**384,324 行** Rust，`lib.rs` 声明 **175 个 mod**，**839 个 `#[tauri::command]`**。

| 模块（顶层） | LOC | 领域 | 判定 |
|---|---|---|---|
| project.rs | 20,490 | 项目/文件操作（51 命令） | KEEP |
| document_engine.rs | 11,128 | 文档引擎（Quarto/pandoc 路线） | UNSURE |
| git.rs | 8,378 | Git（39 命令） | KEEP（diff review） |
| latex_engine.rs | 4,327 | LaTeX 编译（12 命令） | KEEP |
| skills.rs / skills_catalog.rs | 4,311 / 1,259 | skills 目录与货架 | DROP-CANDIDATE（tools gallery） |
| checkpoints.rs + checkpoint_{publication,capture,backup,archive}.rs | 4,036 + 2,151 + 1,516 + 741 + 617 | checkpoint 全链路（14 命令） | KEEP |
| config.rs / storage.rs / paths.rs | 3,783 / 2,609 / 1,205 | 配置、存储、路径 | KEEP |
| language_service.rs | 3,659 | 语言服务器 | UNSURE |
| agent.rs / agent_exec.rs / agent_turns.rs / agent_config.rs | 3,466 / 2,210 / 2,110 / — | agent runtime | KEEP |
| note_search.rs | 2,374 | notes 搜索 | DROP |
| commands.rs | 2,347 | 杂项命令（25） | KEEP（需清理） |
| biber_toolchain.rs / program_locator.rs | 1,861 / 1,626 | 工具链 | KEEP |
| updater.rs | 1,289 | 自动更新 | KEEP（改 feed） |
| pdf_sync.rs | 1,011 | PDF SyncTeX | KEEP |
| mathpix.rs / arxiv_import.rs / zotero.rs / rag.rs / ollama.rs | 1,026 / 915 / 718 / 1,310 / 857 | 外部集成 | UNSURE/DROP |
| notebook_toolchain.rs | 1,475 | Quarto/notebook | DROP |

子目录（LOC / 命令数）：`collab` 42,537 / 147、`acp` 30,483 / 48、`cloud` 27,511 / 31、`cua_driver` 15,546 / 7、`mcp` 13,838 / 24、`document_engine` 7,163、`agent` 7,095、`zotero` 5,759 / 14、`overleaf` 5,269 / 29、`note_vault` 5,095 / 3、`research_tasks` 4,967 / 27、`terminal` 4,622、`system_integration` 3,836、`language_service` 3,562、`typst_sync` 3,147、`research_workspace` 2,334 / 10、`forge` 2,089 / 11、`agent_server` 1,529 / 13。

- **Sidecar**：`src-tauri/binaries/` 只有 `.gitkeep`（126 B）；`tauri.conf.json` 的 `externalBin` 声明 `tectonic`、`tectonic-biber`、`pandoc`、`typst`，实际由 `scripts/fetch-{tectonic,biber,pandoc,typst,quarto}.sh` + `scripts/ensure-e2e-sidecars.sh` 在构建时拉取。
- **Entitlements**（`entitlements.plist`）：`allow-jit`、`allow-unsigned-executable-memory`（WKWebView + hardened runtime 必需）、`disable-library-validation`（spawn 已单独签名的 sidecar 必需）。删 sidecar 才能放宽最后一条。
- **Capabilities**（6 个）：`default.json`（21 权限，main + project-*）、`preview.json`（19）、`presentation.json`（10）、`update.json`（10）、`quick-capture.json`（8，notes 向）、`admin-console.json`（5，**纯 collab server 控制台，删 collab 即删**）。
- **删 collab/server 会碎的东西**：`src-tauri` 的 dev-dep `simpleafy-server`（只出现在 `src/collab/*` 的 `#[cfg(test)]` 里，如 `collab/commands.rs:1447,2186`）；`capabilities/admin-console.json` 与 `admin-console-*` 窗口；CSP 里的 `simpleafy-artifact:` 自定义 scheme；deep-link scheme `simpleafy`；CI 的 `e2e-collab-linux` job、`scripts/e2e-collab-browser.sh`、`tools/collab-bakeoff`、`tools/overleaf-ce`、`deploy/server`、`render.yaml`、`.github/workflows/release-server.yml`（699 行）；workspace `Cargo.toml` 的 `[profile.release.package.simpleafy-server]` 与 `profile.server-release`。

## 4. 改名面（checklist）

1. `src-tauri/tauri.conf.json`：`productName "Simpleafy"`、`identifier "io.github.allenyolk.simpleafy"`、窗口 `title "Simpleafy"`、`bundle.publisher "Simpleafy"`、`homepage "https://github.com/AllenYolk/simpleafy"`、`copyright`、`plugins.deep-link.schemes ["simpleafy"]`、`plugins.updater.endpoints`（`github.com/Oleafly/Oleafly（硬 fork 上游基线）/releases/latest/download/latest.json`）+ **`pubkey`（必须换成自己的 minisign 公钥，不是改名）**、CSP `frame-src 'self' simpleafy-artifact: http://simpleafy-artifact.localhost`、`windows.wix.componentGroupRefs ["SimpleafyExplorerMenu"]`。
2. `src-tauri/Cargo.toml`：`name = "simpleafy"`、`[lib] name = "simpleafy_lib"`、`default-run = "simpleafy"`；24 个包名 `simpleafy-*` + 根 `Cargo.toml` 的 `[profile.*.package.simpleafy-server]`。
3. 二进制名：`crates/simpleafy-cli/Cargo.toml` `[[bin]] name = "simpleafy"`；`src-tauri/src/bin/simpleafy-cli.rs`（3 行，产出 app 内 `simpleafy-cli`）；`crates/simpleafy-sandbox` `[[bin]] simpleafy-sandbox-launch`；`crates/simpleafy-server` bin。
4. `package.json`：`name "simpleafy"`、`description`、`author`、`packageManager pnpm@11.9.0`；`pnpm-lock.yaml` 随之变更。
5. 数据目录：`src-tauri/src/paths.rs:39` `home.join(".simpleafy")`；同文件 `ENTRY_TEX = "_simpleafy_entry.tex"`、`ENTRY_STEM`；仓库内 `.simpleafy` 916 处、`.simpleafy-checkpoints` 32、`.simpleafy-runs` 29、`.simpleafy-dev` 27、`.simpleafy-latexmkrc` 14、`.simpleafy.app` 42；`crates/simpleafy-core/resources/latexmk/simpleafy.latexmkrc`。
6. 环境变量 `SIMPLEAFY_*`（40+ 个）：`SIMPLEAFY_DATA_DIR` 1013、`SIMPLEAFY_SMTP_URL` 77、`SIMPLEAFY_MAIL_FROM` 64、`SIMPLEAFY_PUBLIC_URL` 60、`SIMPLEAFY_GITHUB_CLIENT_ID` 60、`SIMPLEAFY_GITHUB_CLIENT_SECRET` 59、`SIMPLEAFY_BLOB_STORE` 53、`SIMPLEAFY_DOMAIN` 48、`SIMPLEAFY_BEHIND_PROXY` 41、`SIMPLEAFY_SERVER` 39、`SIMPLEAFY_TECTONIC` 29、`SIMPLEAFY_TYPST` 20、`SIMPLEAFY_CLI` 19、`SIMPLEAFY_LATEXMK` 15（server 相关随 server 一起消失）。
7. MCP：`server.json`（`name "io.github.allenyolk/simpleafy"`、`title`、`websiteUrl`、`packages[].identifier .../simpleafy.mcpb`）；`mcpb/manifest.json`（`name "simpleafy"`、`display_name`、`user_config.simpleafy_command`、`env SIMPLEAFY_CLI`）；`.github/workflows/mcp-registry.yml`（162 行）。
8. 更新/镜像：`scripts/update-feed.sh`（`MIRROR_URL=https://mirror.example.edu`、`MIRROR_R2_BUCKET=simpleafy-mirror`）；`src-tauri/src/updater.rs` 测试里的 mirror.example.edu；`src-tauri/src/single_instance.rs:102` `"Simpleafy.exe"`。
9. Windows 文件关联：`src-tauri/src/system_integration.rs:334` ProgID `Simpleafy.{extension}`、`:348` 注册表键 `"Simpleafy"`（改名会断掉已安装用户的关联）；NSIS 22 种语言。
10. 品牌文本：`src-tauri/infoplist/zh-Hans.lproj/InfoPlist.strings`（`CFBundleDisplayName/Name = "Simpleafy"`）、`sonar-project.properties`（`sonar.projectName=Simpleafy`）、`CITATION.cff`、`render.yaml`（`simpleafy-server` / `ghcr.io/simpleafy/simpleafy-server`）、README + `docs/`（3,095 处）+ `docs/readme-translations/*`（10+ 语言）。
11. 规模：大小写不敏感 `simpleafy` 出现次数 — `src` 20,557、`crates` 7,885、`src-tauri/src` 5,863、`docs` 3,095、`scripts` 581、`packages` 467、`e2e` 360、`web` 189，合计约 39,000 处，分布在 **3,335 个文件**。纯机械替换可行，但 `SIMPLEAFY_*`、`simpleafy-artifact:`、ProgID、updater pubkey 需人工判断。

## 5. Build + CI

- **工具链**：`package.json` `engines.node ">=22.13 <25"`、`.nvmrc 22.22.0`、`packageManager pnpm@11.9.0`；`rust-toolchain.toml` `channel 1.98.1` + rustfmt + clippy（minimal）；MSRV 承诺 `src-tauri` 1.89、`simpleafy-cli` 1.89、`simpleafy-core` 1.87（注释说用 `cargo +1.87.0` 单独验）。`.cargo/config.toml`：`target-dir = "src-tauri/target"`。`.githooks/pre-commit`（`prepare` 脚本设置 `core.hooksPath`）。
- **Vendor / patch**：`[patch.crates-io]` 三个本地 crate — `vendor/portable-pty` 2,803 行、`vendor/tauri-plugin-playwright` 1,944（仅 `e2e-testing` feature）、`vendor/tauri-plugin-single-instance` 688。`patches/` 6 个 pnpm patch（codemirror-emacs、d2、emscripten-wasm-loader、hunspell-asm、pdfjs-dist、tiptap-markdown）。
- **拉取脚本**：`scripts/fetch-{tectonic,biber,pandoc,typst,quarto}.sh`、`scripts/fetch-language-servers.mjs`、`scripts/ensure-e2e-sidecars.{sh,ps1}`、`scripts/build-synctex-wasm.mjs`、`scripts/build-artifact-runtime.mjs`（`dev`/`build` 前置）。
- **Workflows（10 个）**：`ci.yml` 2,123 行 / **22 个 job** — markdown-platform-smoke、frontend、unit（3 shard）、unit-coverage、frontend-windows、rust（test+clippy）、server-web、rust-windows、latexmk-windows（真实 TinyTeX）、cargo-deny、sonarqube、e2e-build-{macos,linux,windows}、e2e（macOS 4 shard）、e2e-linux（8 shard）、e2e-collab-linux、e2e-browser-harness、e2e-windows（8 shard）、installers-windows。`release.yml` 899（build matrix、finalize-updater、release-metadata、publish、mcp-registry、draft-ready、guard-incomplete）；`release-server.yml` 699（image+静态二进制、publish、draft、promote、desktop-latest、sync 到 `Simpleafy/simpleafy-server`）；`release-cli.yml` 277；`mcp-registry.yml` 162；`readme.yml` 168；`comment-commands.yml` 96；`downloads-badge.yml` 61；`codeql.yml` 41；`build-biber.yml` 35。
- **测试量**：`#[test]`/`#[tokio::test]` 共 **11,724** 个（src-tauri 5,460、server 1,043、core 920、cli 834、online 771、agent 507、research 481、collab 410、preflight 168、doctools 154、sandbox 151、collab-protocol 146、acp 135、forge 102、history 88、downloads 82、live 78、lint 66、secrets 36、synctex 34、ot 29、net 13、s3 8、synctex-wasm 8）；drop 集合占 2,600。`#[cfg(test)]` 模块 1,239 个。nextest 测试目标 **93** 个（server 62、cli 6、core 5、collab 5、preflight 3、online 3、acp 2、history 2、其余各 1）——**62/93 是 server 的**。E2E：`e2e/tests/*.spec.ts` **161** 个 + `web/e2e/compile.spec.ts` 1 个；vitest `*.test.ts(x)` **2,225** 个（`src`+`packages`+`web`）。
- **i18n**：`src/i18n/locales` **22 种语言**、427,420 行 JSON；连同 `crates/simpleafy-{collab,server}/locales` 共 616 个 locale 文件。
- **单人必须维持的**：`pnpm install`（6 个 patch）+ 3 个 vendored Rust crate + 5 个 toolchain 拉取脚本 + Node 22 / pnpm 11.9 / Rust 1.98.1 三件套；cargo 三道闸（nextest、clippy `-D warnings`、cargo-deny）+ MSRV 1.87 复核；22-job CI（含 3 个 OS 的真实 app e2e 分片）；SonarQube + CodeQL；4 条 release 流水线；以及一批「生成物新鲜度」检查（`i18n:types:check`、`mirror:check`、`tauri-versions:check`、`typst-toolchain:check`、`language-servers:check`、`check:performance`、`check:web-budget`、`gen:conversion-matrix`）。

## 6. 风险（让精简 fork 变痛的地方）

1. **两个汇聚点**：`simpleafy-cli`（16 个 workspace 依赖，含 5 个 drop）和 `src-tauri`（175 mod、839 命令）。删 collab/online/forge 意味着同时改 `lib.rs` mod 列表、`generate_handler!` 注册、capabilities、以及前端调用方（`src` 里 20,557 处 `simpleafy` 提及）。
2. **src-tauri 的 dev-dep `simpleafy-server`**：删 server 后 `cargo test` 在 `src/collab/*`（42,537 行）清理完之前无法编译。
3. **`simpleafy-research` 45,012 行**：不碰 drop 集合（好），但是调度器 + MCP bridge + 任务工具的大面积，单作者产品可能只需要其中一部分；拆它比拆 collab 难，因为前端 `research_tasks`（27 命令）/ `research_workspace`（10 命令）已深度接线。
4. **Feature flag 嵌在主路径**：`src-tauri` 的 tauri `unstable` + `macos-private-api`（注释明确说「dropping the feature is a separate change」，`webview_frame.rs`/`webview_focus.rs` 依赖）；`e2e-testing` → `tauri-plugin-playwright` + `simpleafy-collab/e2e-hooks`；`simpleafy-cli` 的 `proofread`（harper-core，需 Rust 1.90+）被 `src-tauri` 显式打开。
5. **生成物 + 新鲜度闸**：`src/i18n/resources-types.d.ts`（`pnpm i18n:types`，CI 校验）、`docs/conversion-matrix.md`、model metadata、skills catalog/pack、research seeds、dictionaries catalog、typst toolchain catalog —— 每个都是持续更新的数据源，单人要么继续喂，要么连检查一起删。
6. **平台专有位**：11 个 `*linux*`/`*windows*`/`*macos*` 的 `.rs`（`linux_gtk.rs` 等，Sonar 里专门排除）、macOS `objc2-app-kit`/`security-framework` 胶水、Windows `webview2-com` + NSIS hooks + WiX explorer-menu fragment、Linux 静态 `liblzma`（TinyTeX ARM64）。
7. **Windows 关联与 updater**：ProgID `Simpleafy.{ext}` + 注册表键 `Simpleafy` 改名会断老用户关联；updater `pubkey` 与 mirror（`mirror.example.edu` / R2 bucket `simpleafy-mirror`）必须整套换成自己的，否则自动更新会验签失败。
8. **浏览器应用是成套的**：`crates/simpleafy-synctex-wasm` + `profile.wasm-release` + `web/` + `vite.web.config.ts` + `scripts/build-synctex-wasm.mjs` + `web/e2e`；要么整体删，要么整体留。
9. **E2E 成本**：161 个 spec 需要真实 sidecar 与三平台 app 构建（`scripts/e2e.sh`、`e2e-linux.sh`、`e2e.ps1`、`linux-e2e.Dockerfile`、`e2e-run-lock.sh`），单人维护基本要缩到 macOS-only + 少量关键路径。
10. **AGPL-3.0-or-later**：所有 crate 与 `package.json` 都是 AGPL；fork 的许可策略需你决定（未做法律核查）。

## 7. 未验证 / 未检查

- 未运行任何 build / test / typecheck / install（只读约束）；LOC 为 `wc -l` 全量 `*.rs`，**含** `#[cfg(test)]` 代码，未拆分生产/测试行数。
- 「作用」一栏来自各 crate 的 `description` 字段与目录列表，未逐个通读源码。
- 耦合判断**仅依据 Cargo.toml 依赖声明**；未验证 `simpleafy-cli` 的 `server/`、`remote/`、`auth/` 在移除 collab/online/forge 后是否真能编译通过。
- 未审计前端/TS 的一半（只统计了 `simpleafy` 出现次数、测试文件数、locale 规模）。
- 未读 CI job 内部实现（只取 job 名与文件行数），未估算 runner 成本与实际耗时。
- 未检查 `Cargo.lock` / `pnpm-lock.yaml` 在改名后的实际 diff 规模，未检查 `node_modules` 是否存在、fetch 脚本是否可离线。
- 未细看 `deploy/server`、`tools/overleaf-ce`、`tools/collab-bakeoff`、`docs/developer`、`.biome`、`e2e/COVERAGE.md`。
- 未核实 AGPL 许可对 fork 的具体约束。

---

# 前端与功能耦合

# Simpleafy fork-readiness audit — frontend + feature half

Repo: `work/simpleafy-upstream` @ `b062026` (2026-12-06), read-only. All numbers from commands run in that tree.

## 1. src/ map

`src` = **4237 files / 1,239,403 lines** (non-test: **810,854**).

| dir | files | lines |
|---|---|---|
| components | 2002 | 462,378 |
| lib | 829 | 153,503 |
| i18n | 607 | 431,814 |
| features | 469 | 106,269 |
| store | 221 | 59,517 |
| hooks | 35 | 3,124 |
| contributions | 33 | 4,799 |
| styles | 7 | 3,253 |
| assets | 6 | 6,526 |
| build | 7 | 1,045 |
| developer | 6 | 1,118 |
| types / shims | 1 / 3 | 34 / 59 |
| root (`App.tsx` etc.) | 11 | 5,964 |

### src/components (2002 / 462,378)

| subdir | files | lines | what it is (files read) |
|---|---|---|---|
| notes | 428 | 98,851 | Tiptap markdown notes app: `NoteDocument.tsx` (backlinks, block refs, citations, slash menu), `NotesWorkspace.tsx`, `NoteGraph.tsx`; `artifact-runtime/` = sandboxed iframe artifacts |
| editor | 326 | 75,050 | CodeMirror host; breakdown below |
| settings | 241 | 64,983 | `ai/` 43f/13,546, `research/` 18f/4,501, `cloud/` 13f/3,649, `snippets/` 12f, `template-packs/` 5f, `desktop-apps/` 8f, `browser-sign-in/` 7f, `git-hosting/` 6f |
| ai | 207 | 51,569 | `ChatCore.tsx` 5,090, `chat-parts.tsx` 1,605, `acp/` 50f/11,221, `turns/` 9f/2,313, `composer/` 20f, `activity/` 10f, `home/` 8f, `usage/` 11f |
| layout | 201 | 43,194 | `SettingsModal.tsx` 1,901, `SourceControl.tsx` 1,763, `CompileControls.tsx` 1,115, `TopToolbar.tsx` 1,006, `SearchOmnibar.tsx` 850, `CommandPalette.tsx` 208; `overleaf-sync/` 8f/960 |
| ui | 201 | 26,050 | Primitives; `comments/` 23f/8,337 = collab comment threads |
| library | 66 | 17,384 | `Library.tsx` 1,362, `HomeDock.tsx` (dock incl. tools gallery), template import/generate; `overleaf/` 9f/2,211 |
| research | 43 | 16,065 | `tasks/` 28f/11,840, `workspace/` 5f/1,924 |
| tools | 48 | 15,368 | `LiteratureSearchPanel` 1,155, `ReferenceToolView` 915, `ConverterToolView` 856, `DocumentCitationScanPanel` 864, `LabSearchPanel` 721, `EquationToolView`, `PaperReviewPanel` |
| preview | 54 | 14,369 | `PreviewPane.tsx` 1,861, `PreviewWindow.tsx` 1,195, `PdfToolbarControls.tsx` 832, `use-pdf-annotations.tsx` 501 |
| dock | 20 | 5,438 | Terminal: `TerminalPane.tsx` 849, `TerminalDock.tsx` 536 |
| tour / preflight / usage / integrations / open-folder / cloud / presentation | 6/22/4/5/9/12/10 | 3,902/2,942/2,387/1,990/1,982/1,469/1,406 | tours; preflight (incl. `AtsCard.tsx`); usage report; `PublishDialog.tsx`; folder-trust banners; `CloudSyncKeeper.tsx`+`ConflictCopyDialog.tsx`; deck window |
| import / packages / diagram / collab / deadlines / zotero / typst-* / migration / icons / pdf / branding / community | 2–10 each | 49–1,364 | LaTeX source viewer, TeX package dialog, diagram CM extensions, collab slot shims, deadlines, Zotero dialogs, Typst export/packages/upgrade/variants, LaTeX→Typst migration, `pdf/` = `pdfController.ts` (14) + `PdfViewer.tsx` (60) |

`src/components/editor` breakdown: root 181f/43,833 (`CheckpointsPanel.tsx` 1,946, `Editor.tsx` 584, `LogPane.tsx` 814, `ProjectInfo.tsx` 800), `cm/` 84f/18,028 (language service, project intelligence, `inline-ai/` 16f/2,803), `wysiwyg/` 34f/8,884, `diff/` 14f/2,195, `deck/` 7f/1,118, `board/` 5f/553 (Excalidraw), `tests/` 1f/439.

### src/features (469 / 106,269)

| subdir | files | lines | what |
|---|---|---|---|
| collab | 288 | 62,107 | Self-hosted collab server client: `live/` 72f/15,740, `sharing/` 77f/14,841, `comments/` 20f/7,424, `suggestions/` 16f/4,368, `console/` 20f/3,484 (admin), `chat/` 6f/2,740, `notes/` 8f/1,808, `links/` 10f/1,688, root 53f/9,437 (`AddServerDialog`, `SecurityLogTab`, `MembersTab`) |
| snippets / tools-ai / presentation / pdf-annotations | 34/20/12/9 | 5,009/4,201/1,419/1,354 | snippet parse+expand; AI-converter progress labels; pdfpc/Typst speaker notes; PDF annotation → source line |
| root | 106 | 32,179 | Non-UI logic: `latex-to-typst-migration.ts` 1,228, `latex-insights.ts` 1,162, `latex-document-settings.ts` 1,155, `ad-hoc-converters.ts` 1,036, `zotero-cite.ts` 622, `citation.ts` 559, `synctex.ts` 501, `export.ts` 417, `typst-live-preview.ts` 381 |

## 2. Feature inventory

Flags: settings `experimentation` block (`src/store/settings.ts:1497`) = `latexTools`, `notes`, `overleafLive`, `overleafDeletes`, `pdfReview`, `aiCompletion`; Research Tasks = backend config flag `src/store/research-tasks-flag.ts` (`research_tasks_enabled`). No GrowthBook/PostHog-style flag system.

| area | where | flag | verdict |
|---|---|---|---|
| Editor / CodeMirror | `components/editor` + `cm/`, `packages/editor` | — | KEEP |
| PDF preview | `components/preview`, `components/pdf`, `packages/preview` | — | KEEP |
| SyncTeX | `features/synctex.ts` (+904-line test), `lib/preview-forward.ts` | — | KEEP |
| AI assistant panel | `components/ai` (ChatCore 5,090) | — | KEEP |
| CLI-agent (ACP) UI | `components/ai/acp`, `store/acp-sessions.ts` (835) | — | KEEP |
| Inline ⌘L selection edit | `components/editor/cm/inline-ai`, `store/inlineEdit.ts`, key `lib/built-in-keys.ts:32` (`askAiEditSelection: editor("Mod-l")`) | — | KEEP (core differentiator) |
| Diff review of agent edits | `components/editor/diff`, `store/agent-file-changes.ts`, `components/ai/turns` | `pdfReview` gates `TurnChangesCard` | KEEP — but see §6 gap |
| Checkpoints / history | `components/editor/CheckpointsPanel.tsx` (1,946) | — | KEEP |
| Git panel | `layout/SourceControl.tsx` (1,763), `store/git-status.ts` | — | KEEP |
| Citations / Zotero | `features/{citation,zotero-cite}.ts`, `components/zotero`, `lib/{citation,document-citation,zotero}`, `store/zotero-*` | — | KEEP |
| Literature search | `components/tools/{LiteratureSearchPanel,LabSearchPanel}`, `store/{literature,alphaxiv-connector}.ts` | — | UNSURE (keep search, drop gallery shell) |
| Templates | `store/template-packs.ts`, `settings/template-packs`, `library/Template*`, `packages/templates` | — | UNSURE (keep local, drop pack download) |
| Tools gallery | `components/tools` (48f), `lib/tool-catalog.ts` (940, 30+ converters), `features/tools-ai` | `latexTools` | DROP-CANDIDATE |
| Preflight | `components/preflight`, `packages/preflight` | — | UNSURE (keep LaTeX checks, drop `AtsCard.tsx`) |
| Export / convert | `features/{export,ad-hoc-converters,mermaid-export,equation-export}.ts` | — | UNSURE |
| Notes | `components/notes` (98,851 lines) | `notes` | DROP-CANDIDATE (largest cut) |
| Live collaboration | `features/collab` (62,107), `components/collab` | none (server presence) | DROP-CANDIDATE |
| Cloud sync | `components/cloud`, `store/{cloud,cloud-backups}.ts`, `settings/cloud` | none | DROP-CANDIDATE |
| Forge / GitHub accounts | `lib/forge.ts`, `store/forge-accounts.ts`, `settings/git-hosting`, `integrations/PublishDialog.tsx` | none | DROP-CANDIDATE (keep plain git remote) |
| i18n (22 langs) | `src/i18n` | — | DROP-CANDIDATE (→ en) |
| Diagram composer | `components/diagram`, `store/diagram-composer.ts`, `packages/diagram` | — | DROP-CANDIDATE |
| Whiteboards | `components/editor/board` (Excalidraw, 5f/553), `build/excalidraw-assets.ts`; 30 files mention excalidraw | — | DROP-CANDIDATE (cheap) |
| Spreadsheets | `editor/SheetFilePreview.tsx`, `features/table-import.ts`, `TableImportDialog.tsx` (8 files) | — | DROP-CANDIDATE (cheap) |
| Terminal | `components/dock` (20f/5,438), pane id `terminal` | — | UNSURE |
| Computer Use | `store/cua-spaces-connector.ts`, `settings/desktop-apps` (8f/1,703) | — | DROP-CANDIDATE |
| Project library / shelf | `components/library` | — | KEEP (simplify) |
| Settings | `components/settings` (241f), `layout/SettingsModal.tsx` (15 sections) | — | KEEP (prune) |
| Quarto / Calepin notebook engines | `store/notebook-toolchain.ts` (378), `lib/notebook-engines.ts`, `features/runtime-setup.ts` (30 quarto / 37 calepin hits) | — | DROP-CANDIDATE |
| Research Tasks | `components/research` (43f), `store/research-tasks.ts` (696), `lib/research-tasks.ts` (561) | `research_tasks_enabled` | UNSURE — see §6c |

No `whiteboard`-named code and no separate resume/ATS module beyond `AtsCard.tsx`.

## 3. Coupling (references from outside the dropped area, non-test, excl. `src/i18n`)

| dropped area | files outside it referencing it | notable |
|---|---|---|
| notes | 28 | `App.tsx`, `WindowContent.tsx`, `contributions/{commands,tabs}.tsx`, `editor/{Editor,markdown-model,wysiwyg/WysiwygEditor,EditorTabStrip,note-tab-menu,SheetFilePreview}.tsx`, `preview/PreviewFrame.tsx`, `ai/{ChatCore,acp/acp-attachments}.tsx`, `lib/{ai-context,mcp-bridge,open-location}.ts`, `settings/{NotesAppearance,PeriodicNotesSettings}.tsx`; flag read at 45 sites |
| collab | 28 | `App.tsx`, `WindowContent.tsx`, `contributions/tabs.tsx`, `layout/{CollabLiveKeeper,CollabLinkKeeper,SettingsModal,TopToolbar,WorkspaceControls}.tsx`, `editor/{CodeMirrorEditor,Editor,SelectionActionMenu,EditorContextMenuItems,MarkdownToolbar}.tsx`, `preview/{PreviewPane,use-pdf-annotations}.tsx`, `files/FileTree.tsx`, `library/{Library,ProjectImportMenu}.tsx`, `features/pdf-annotations/locate.ts` |
| cloud / forge / tools | 10 / 13 / 13 | tools: `App.tsx` (4 lazy imports), `contributions/commands.tsx` (`latexToolsEnabled`), `library/HomeDock.tsx` |

**The real seam is `src/lib/collab-live-bridge.ts` (465 lines), imported by 48 non-test files** incl. `store/files.ts`, `store/compile.ts`, `editor/CodeMirrorEditor.tsx`, `editor/diff/DiffView.tsx`, `layout/CompileControls.tsx`, `lib/read-only-files.ts`. Stub it and collab removal becomes local.

Store slices to delete (of 106 non-test store files / 24,863 lines): `cloud`, `cloud-backups`, `forge-accounts`, `note-tabs`, `notes-prefs`, `notes-view`, `cua-spaces-connector`, `diagram-composer`, `deadlines`, `notebook-toolchain`, `overleaf-{import,sync}`, `template-packs`, `template-{link,request}`.

Central wiring files where the subtraction lands:
- `src/App.tsx` (1,452) — imports `CollabActivitySlot`/`CollabSyncPauseSlot`/`ShareDialogHost`, `CloudSyncHost`, `CollabLiveKeeper`, `CollabLinkKeeper`, 4 lazy tool views, `noteHistoryAt`, `useNoteTabsStore`
- `src/WindowContent.tsx` (264); `src/store/pane-layout.ts` (532) — `PaneId = "sidebar" | "editor" | "pdf" | "terminal" | "assistant"`, with `PANES`, `STORAGE_RANK`, `SEPARATOR_IDS`, `MISSING_SPOTS` enumerating panes; `src/lib/panel-layout.ts` (814); `src/lib/workspace-layout.ts` (56); `src/store/saved-layouts.ts` (237)
- `src/contributions/index.ts` (16) → `tabs.tsx` (142; 11 rail tabs incl. `collab`/`comments`/`chat`/`notes`/`research`), `commands.tsx` (1,453), `presentation-commands.tsx`, `ai-toolsets.ts`, `context-providers.ts`
- `src/components/layout/CommandPalette.tsx` (208), `SettingsModal.tsx` (1,901), `src/components/settings/settings-search.ts`, `src/store/settings.ts` (2,514), `src/components/layout/TopToolbar.tsx` (1,006), `src/components/library/HomeDock.tsx`

## 4. i18n cost

- **22 locales × 26 namespaces = 572 JSON files**, 427,420 lines; plus 35 non-locale files in `src/i18n` (607 files / 431,814 lines).
- `en`: 26 files, 19,314 lines, **14,883 leaf strings**. Largest: `settings.json` 2,278, `researchTools.json` 1,674, `editor.json` 1,665, `notes.json` 1,340, `shell.json` 1,329, `collab.json` 1,195, `ai.json` 876.
- Strings are **key-based and type-checked**, not inline: 12,850 `t(($) => …)` + 3,516 `i18n.t(($) => …)` call sites vs **6** untyped `t("…")`. Types come from `scripts/i18n/gen-types.ts` (`i18n:types`, `i18n:types:check`) plus `i18n:validate`.
- Locales already drift: `pt-BR` 15,198 vs `en` 14,883; `zh-Hans`/`ja` 14,570.
- Collapsing to one language: delete 21 locale dirs (~408k lines); keep `src/i18n/{index,resources,desktop}.ts` + `glossary.json`; drop the `import.meta.glob` lazy catalogs in `resources.ts`, `SupportedLocale` from `packages/i18n-contract` (4 tests), and `src/i18n/desktop.ts` locale-dependent menu names (`finder-menu-names.test.ts`); re-run `i18n:types`. **Call sites need no edits** — the payoff of typed keys. `notes.json`, `collab.json`, `cloud.json` go wholesale with their features.

## 5. Test surface

- `src`: **1,820 test files / 428,549 lines** — components 997 (notes 207, editor 179, layout 124, settings 106, ai 101, ui 87, library 32, preview 29, tools 24, research 22, files 14, preflight 11, dock 9, collab 6, diagram 5), lib 417, features 221 (collab 136, snippets 13, tools-ai 8, presentation 6, pdf-annotations 4), store 115, contributions 26, hooks 16, i18n 9, styles 5, developer 3, build 3, root 5.
- `packages`: **382 test files** — editor 154, wysiwyg 45, preview 36, preflight 34, latex 15, diagram 14, ai-tools 12, deck 11, ai-core 11, snippets 10, pdf-to-latex 10, search-query 8, workspace 5, templates 4, i18n-contract 4, latex-intelligence 3, registry 2, conversion-registry 2, compile-port 2.
- `e2e/tests`: **161 specs** — notes 23, agent 6, research 4, typst 3, pdf 3, template 3, diagram 3, latex 2, git 2, terminal 2, collab 1, cloud 1, acp 1, sync 1.
- `test/`: 26 files = fixtures + 3 perf harnesses (`editor-large-document`, `typst-forms`, `shared-editing`).
- A notes+collab+cloud+tools cut removes roughly **207 + 136 + 24 + ~10 store + 23 e2e ≈ 400 test files**; `packages/{wysiwyg,deck,diagram}` go with their features.

## 6. Where depth goes (read these first)

**(a) Selection / inline edit flow**
`src/lib/built-in-keys.ts:32` (`askAiEditSelection: editor("Mod-l")`) → `src/components/editor/cm/inline-ai/`: `plugin.ts` (176), `InlineEditPanel.tsx` (348), `PromptPopover.tsx` (242), `DiffActionBar.tsx` (148, accept = Enter / reject = X / retry / open-in-agent), `openSession.ts` (50), `promptWidget.tsx` (39), `diff-ranges.ts` (24), `pending-range.ts` (22), `SavedInstructionChips.tsx` (54); plus `src/store/inlineEdit.ts` (79), `src/components/editor/SelectionActionMenu.tsx`, `EditorContextMenuItems.tsx`.

**(b) Diff rendering and accept/reject**
`src/components/editor/diff/`: `DiffView.tsx` (401, `@codemirror/merge` MergeView/unifiedMergeView), `change-controls.ts` (170, per-change widget with `run`), `InlineDiffPreview.tsx` (124), `split-resizer.ts` (102), `sides.ts` (15), `diff-config.ts` (3). State: `src/store/diff.ts` (75), `src/store/agent-file-changes.ts` (307), `src/lib/myers-diff.ts` (197). Agent-turn review: `src/components/ai/turns/TurnChangesCard.tsx` (740) + `turn-review-store.ts` (264) over `src/lib/agent-turns.ts` (137).

> **Gap to know before polishing:** agent-edit review is **revert/redo, not hunk accept/reject** — `agentTurnRevert` / `agentTurnRevertUnits` / `agentTurnRedo` / `agentTurnRedoUnits` (per-file and per-change-unit, via `turn-review-store.ts:248`). Real accept/reject exists only in inline-ai's `DiffActionBar` and in `src/features/collab/suggestions/` (16f/4,368), which is server-backed (`collabSuggestionAccept/Reject` tauri commands, `comments-store`, `live-store`) — i.e. **not salvageable** for a single-author fork. Hunk-level accept/reject for agent edits is new work, and it should be built on `agent-file-changes.ts` + `diff/change-controls.ts`, not on collab suggestions.

**(c) Agent task / worktree isolation UI**
Research Tasks: `src/components/research/tasks/` (28f/11,840 — `TaskDetailDialog.tsx` 1,603, `brief/BriefFields.tsx` 741, `TaskComposer.tsx` 676, `ResearchTasksPanel.tsx` 645, `progress/TaskProgressTab.tsx` 379), `src/components/research/workspace/` (5f/1,924), `src/store/research-tasks.ts` (696), `src/lib/research-tasks.ts` (561 — one of only 5 files mentioning `worktree`). CLI-agent path: `src/components/ai/acp/` (50f/11,221 — `AcpWorkspaceAssistant.tsx` 804, `projection.ts` 482, `AcpHistoryDialog.tsx` 424, `AcpControls.tsx` 344, `ElicitationCard.tsx` 332, `agent-marks.tsx` 212), `src/store/acp-sessions.ts` (835, imported by 22 non-test files).

**(d) PDF ↔ source sync**
`src/features/synctex.ts` (501; `synctex.test.ts` 904), `src/components/pdf/pdfController.ts` (14) + `PdfViewer.tsx` (60), `src/lib/preview-forward.ts`, `src/store/preview-detached.ts`, `src/components/preview/PreviewPane.tsx` (1,861).

**(e) Compile error surfacing**
`src/components/editor/cm/compile-error-linter.ts` (47), `src/lib/compile-error-codes.ts` (273), `src/lib/compile-error-excerpt.ts` (66), `src/components/editor/LogPane.tsx` (814), `src/store/compile.ts` (2,749).

## 7. Unverified / not checked

- Nothing built, installed, type-checked or run; no test executed. All figures are static counts (files, lines, grep hits, JSON key counts).
- Line counts are raw `wc -l` over every file in a dir incl. `.css`/`.json`/`.csl`; they are not "source lines".
- KEEP / DROP-CANDIDATE / UNSURE verdicts are my judgement from directory contents and a handful of read files, not usage telemetry.
- Not audited: `crates/`, `src-tauri/`, server code, `deploy/`, `web/`, `mcpb/`, `vendor/`, `fixtures/`, `scripts/` beyond `package.json` script names — backend cost of each drop (Tauri commands for collab/cloud/forge, self-hosted server) is unknown.
- Flags not traced at runtime: `notes`/`latexTools` default `false` (`settings.ts` 1,382 / 2,325) but I did not verify every gate; `research_tasks_enabled` comes from backend config I did not read.
- Not measured: i18n key *usage* per namespace, whether `packages/i18n-contract` is consumed outside `src/i18n`, dependency/bundle weight of dropped areas (124 deps / 29 devDeps unattributed).
- `quarto`/`calepin`/`excalidraw` hit counts include test and i18n files; production-only impact not isolated.
- No git operations; repo untouched (`git status` clean).
