# simpleafy 产品 spec

日期：2026-12-06（grill 后改写）　状态：方向与范围已定，尚未开工　底座：基于 Oleafly 的硬 fork

术语以 `GLOSSARY.md` 为准，不可逆的取舍记在 `docs/adr/`。本文与 ADR 冲突时以 ADR 为准。

---

## 1. 一句话定义

> 一个本地 LaTeX 工作区：你划定范围，AI 只在范围内改，越界的改动会被撤回并报告；每一轮改动都按改动单元审阅，可以逐个撤回。

单作者 + AI 的论文写作工具。源码是唯一真相来源，人始终能自己动手写字。

## 2. 定位

| 维度 | 取值 |
|---|---|
| 用户 | 黄一凡本人，先自用；是否推广以后再说 |
| 场景 | 单人写论文（ICLR/NeurIPS 类），不追求团队协作 |
| 格式 | 只做 LaTeX（Typst 不再作为后期方向，代码随减法删除） |
| 形态 | 本地桌面应用（Tauri + Rust + React），只支持 macOS arm64，界面只有英文（ADR-0002） |
| 审美 | 轻量、扁平、少即是多；功能做减法，少数几处做深度 |

**明确不做**：多人实时协作、自托管服务器、自有账号体系、Google Drive 同步、定时打包备份集、笔记库（及 Notes 同步）、知识库、模板库、工具百宝箱、内置文献检索、自动更新。（单人多机项目库与设置增量云同步按 ADR-0007 恢复，仅支持 S3 兼容存储与 Dropbox 单活后端。）

## 3. 核心设计原则

### 3.1 作用域契约

「AI 一动就全改掉」的根因是它每次拿到的授权是整个文件，所以每次改动都要有**范围**。

1. **范围**由**范围条**声明，首版四档：选区、小节、文件、整个项目（复用现有大纲索引与文件树，段落 / `\item` 粒度以后再说）。
2. **选区改写**必须有选区；**Agent 面板**里的范围是可选的——不声明时这一轮的范围就是整个项目，没有冻结区，只做按改动单元审阅。
3. 范围之外是**冻结区**。执行方式是**事后对账**（ADR-0004）：CLI agent 自己写盘，所以每一轮开始前拍快照、结束后按改动单元比对，落在冻结区的改动单元自动撤回；权限请求里能看出越界的，提前拒绝，作为第二道保险。
4. **越界报告**放在本轮审阅卡里，单独一段「越界已撤回 N 处」；每个被撤回的改动单元可手动「仍然保留」；下一轮自动告诉 agent 它上一轮越界的改动已被撤回。
5. 范围内的改动单元默认保留，作者可逐个撤回。命令、公式、引用键的改动不做特殊处理。
6. **意图**（改错字 / 重写 / 挪位置 / 调格式）只写进提示词，不做机器检查。

### 3.2 权限随粒度递减

| 轨道 | 粒度 | AI 入口 | AI 权限 | 人的角色 |
|---|---|---|---|---|
| 结构轨 | 节、文件、挪动 | Agent 面板里的 CLI agent | 可主动改，受范围约束 | 按改动单元审阅 |
| 段落轨 | 重写、扩写、压缩 | 选区改写 | 给一版替换，不接受就不落盘 | 接受或拒绝 |
| 句子轨 | 措辞、抠字 | 句子轨建议 | 只给复述与候选，默认不动 | 自己改 |

越细的一层，AI 权限越小。

三轨记录汇入 Agent 面板的同一条扁平时间线：聚焦轮次展开，历史轮次单行折叠。结构轨结算后先展示越界报告与唯一一份诚实摘要，再展示改动审阅；段落与句子轨保留摘要、结果和源码锚点，指纹失配时提示源码已变化，并提供仅打开文件的动作。新上下文、历史会话和会话操作收拢到顶栏单个次级菜单，编辑器内的就地 diff 与句子建议保留。

### 3.3 句子级为什么不能让 AI 写

逐句抠细节是判断密度最高的一层，AI 强的是生成、弱的是判断：它缺判断的输入（这句在论证里的角色、前后呼应、审稿人会怎么挑），于是用平均学术腔填空；句子级改写最容易磨平作者声音；它没有「不改」这个默认。

因此**句子轨建议**：选中一句 → 专用快捷键 → 一次请求返回**复述**（这句在论证里干什么）+ 2–3 个候选（每个一句理由，标出信息量 / 语气 / 长度的变化）。候选默认折叠，作者点「复述对了」才展开，默认一个都不采用；另设**只标注**一档，只指出问题、不给改写。AI 的力气挪到**一致性检查**。

### 3.4 版本控制

长期版本只有两层：编译成功后的**检查点**，和作者自己的 git（Git 面板保留）。原先「每次 AI 改动自动打点」的要求已撤销；每一轮的快照只服务这一轮的对账与逐个撤回，不是长期回退点。

## 4. 功能范围

原则：**复用优先**——尽量沿用上游基线已有的基础设施，只在作者明确要求的地方重新实现。

### 4.1 保留（KEEP）

- LaTeX 源码编辑器（CodeMirror），拼写 / 语法检查，语言服务器（复用上游的拉取与管理），项目内搜索
- 编译管线（Tectonic 内置，可指定自有 TeX），编译错误呈现
- PDF 预览 + 双向 SyncTeX
- 检查点；Git 面板；内置终端
- **Agent 面板**：只留 CLI agent 标签页——指令框、范围条、权限卡、本轮审阅卡、模型 / 模式切换、登录、历史会话、用量指示、附件；删掉面板首页
- **CLI agent**：目录里保留 codex / pi / agy，只保证 pi 可用（其余 ACP agent 删除）
- **写作 AI 通道**（ADR-0003）：`simpleafy-agent` 只留一次性补全部分（四种 wire 格式都留），没配 API key 时退回 pi 一次性调用
- **选区改写**（⌘L，一问一答 + 重试，预设保留）
- **幽灵补全**（只走直连）
- 文件管理与插入，全部复用现有实现（M1 完成以代码进 `main` 与自动化检查通过为准，不设实机验收卡点，见 `docs/agents/workflow.md`）：项目文件树（移动 / 重命名时自动更新 `\input` / `\includegraphics` 路径）、.bib 条目管理与 `\cite` 插入（BibReferenceList、ProjectCitationPicker）、Zotero、插图（FigureDialog / figure-import）
- CLI（check / lint / mcp / compile，二进制改名 `simpleafy`）与 MCP server，供 pi 调用；删 daemon / remote / server / auth 与协作子命令
- 投稿前检查（simpleafy-preflight）
- **单活云同步**（ADR-0007）：从上游基线 `b062026` 恢复项目库内项目（`~/.simpleafy/projects`）的多机增量同步（含单文件最高 16 GiB 分块传输、内容哈希去重、非破坏性冲突副本保护；外部 `Open Folder` 目录不同步）与应用 `settings.json` 跨机同步；仅提供 S3 兼容对象存储（S3 / Cloudflare R2 / MinIO）与 Dropbox（公开 PKCE），同时生效后端 `≤ 1`（断开后方可切换）；自动同步防抖与最小轮次间隔为 1 分钟（保留手动立即同步与弱网指数退避），CLI agent 运行一轮期间自动挂起以配合事后对账（ADR-0004）；设置位于 `Settings → Integrations → Cloud Sync`，状态同步呈现在首页稿件清单、项目顶栏与命令面板
- Overleaf **导入**（不做双向同步）
- 写论文用的 5 个内置技能：latex-build、pre-submission、verify-claims、review-manuscript、literature-sweep

### 4.2 删（减法）

| 模块 | 备注 |
|---|---|
| 实时协作全家（collab / collab-protocol / live / online / ot / net / forge / server） | Rust 侧约 23.4 万行；先桩掉 `src/lib/collab-live-bridge.ts`（`simpleafy-online` 裁剪保留见 ADR-0005；`simpleafy-s3` 按 ADR-0007 恢复用于单活云同步） |
| 浏览器版 `web/` + synctex-wasm | 它是协作服务器的浏览器入口，离开 server 跑不了 |
| Notes（含 Notes 同步） | 约 9.9 万行 |
| Google Drive 同步、定时打包备份集（`backup.rs`）、Git 托管账号（forge） | 保留普通 git remote；S3/R2 与 Dropbox 单活云同步按 ADR-0007 恢复 |
| i18n 其余 21 种语言 | 只留 `en` |
| 内置 chat agent（内置 chat agent 标签页、run / session / tools / tasks） | ADR-0003 |
| 其余 13 个 ACP agent（Claude Code、Gemini、Cursor 等） | |
| Typst、Quarto / Calepin / Markdown 引擎 | LaTeX only |
| Research Tasks | 约 4.5 万行 Rust + 1.2 万行前端 |
| 视觉（所见即所得）模式 | |
| 工具库（47 个转换器、文献检索、整篇审稿等） | |
| 会议截止日期倒计时（Conference Deadlines） | 会议数据不齐全、超出编辑器边界；前后端模块、内置会议数据与首页 DEADLINE 列已连根移除（#242），保留 `simpleafy-pre-submission` Skill 内的盲审与页数规范文档 |
| 全部模板与 1,700+ 模板包下载 | 新建项目只留「空白」与「导入」 |
| 图表编辑器、幻灯片 / 演讲者窗口、白板、电子表格 | |
| 导出全家桶（Word / EPUB / PPTX / PDF-UA / HTML） | 只留 PDF |
| 简历 / ATS 检查 | |
| 双向 Overleaf 同步 | 只留导入 |
| Computer Use（Cua Driver） | |
| 其余 34 个内置科研技能（共 39 个） | |
| updater 与 4 条 release 流水线、9 个 workflow、dependabot | ADR-0002；CI 只留一个 ubuntu 轻量任务 |

Windows / Linux 代码分支不主动删，只是不构建、不测试。

### 4.3 加法（深度）

- **M2**：作用域契约（§3.1）——范围条、冻结区事后对账、越界报告、按改动单元审阅与逐个撤回。
- **M3**：
  1. 句子轨建议 + 只标注（§3.3），走写作 AI 通道，复用选区改写的就地 diff。
  2. 一致性检查：手动触发、只读，复用 preflight 的全文拼接与问题列表 / 编辑器波浪线，发给直连模型，返回带位置的发现。
  3. 投稿前检查加一个「ML 会议匿名投稿」配置：复用现有盲审泄漏、引用、字体、缺图检查，新增页数上限、checklist 等会议规则，并检查 simpleafy 产物没有混进投稿包；删掉简历 / ATS / 学位论文 / 期刊配置。

推迟（不在 M1–M3）：编译后 PDF 前后对比、claim / 证据台账、段落与 `\item` 粒度的范围、模板库、在浏览器里写自己的论文（上游 web 版随 collab 删除；若要做，需新做桌面端本地 HTTP 服务）。

## 5. 技术底座与仓库

| 项 | 值 |
|---|---|
| 上游（硬 fork 来源） | github.com/Oleafly/Oleafly，AGPL-3.0-or-later |
| 本仓 | github.com/AllenYolk/simpleafy（private），非 GitHub fork |
| 基线 | 上游 `b062026`（2026-12-06），完整 1398 commit + 标签 |
| 上游关系 | 硬 fork：不合回上游、不提 PR；按需 `git cherry-pick -x`，不定期跟进 |
| 改名 | 已按 ADR-0008 完成全仓改名：用户可见身份与内部包名/路径统一为 `Simpleafy` / `simpleafy-*` / `@simpleafy/*` / `.simpleafy/` / `_simpleafy_entry.tex`；上游名称仅保留在致谢与硬 fork 声明处 |
| 许可义务 | 自用无义务；公开发布须保持 AGPL、给源码、保留 `NOTICE` 署名；不得使用上游原有商标 |
| 工具链 | Node 22.22 + pnpm 11.9.0 + Rust 1.98.1 + cargo-nextest |
| 质量闸门 | 本地 `scripts/gate.sh`（tsc + vitest + lint + cargo clippy + 保留 crate 的 nextest）为准，开 PR 前在任一台 Mac 上跑；云端一个 ubuntu 轻量任务只跑前端检查 |
| 协作流程 | 两台 Mac（`mbp` / `mini`），GitHub Issues + 看板 #7；squash merge，一个 ticket 一个提交；见 `docs/agents/machines.md` |

### 减法的耦合点（体检实测）

- **后端两个汇聚点**：`simpleafy-cli`（5 条依赖指向 drop）与 `src-tauri`（依赖 collab / collab-protocol / ot / online / live / forge / s3，dev-dep 有 `simpleafy-server`）。删 `simpleafy-server` 后 93 个 nextest 目标里 62 个是它的；清掉 `src-tauri/src/collab/*` 之前 `cargo test` 编不过。
- **前端一个 seam**：`src/lib/collab-live-bridge.ts`（465 行）被 48 个非测试文件引用，含 `store/files.ts`、`store/compile.ts`、`editor/CodeMirrorEditor.tsx`、`editor/diff/DiffView.tsx`——也正是 M2 要改的文件，所以 collab 这一刀必须先做。
- **中央接线文件**：`App.tsx`、`store/pane-layout.ts`、`contributions/{index,tabs,commands}.tsx`、`layout/{CommandPalette,SettingsModal,TopToolbar}.tsx`、`store/settings.ts`。

### M2 的落点（代码实测）

- 每一轮的快照与改动单元：`src-tauri/src/agent_turns.rs`（`agent_turn_begin` / `finish`，快照持久化但按数量与时间清理）、`crates/simpleafy-core/src/changes`（按文本 / 命令 / 公式 / 环境 / 条目切分），逐个撤回 `agent_turn_revert_units`。
- 审阅卡：`src/components/ai/turns/TurnChangesCard.tsx` + `turn-review-store.ts`；改动单元按钮 `src/components/editor/diff/change-controls.ts`。
- 权限请求拦截点：`src-tauri/src/acp/runtime.rs` 的 `permission_requested`（agent 决定是否发起）。
- 范围来源：前端大纲索引 `src/lib/index/outline.ts`（小节）与文件树；选区直接取编辑器。

## 6. 竞品与差异化依据

| 产品 | 判断 |
|---|---|
| 上游硬 fork 底座 | Simpleafy 的硬 fork 来源；source-first 且已 agent 化，但上游方向是全能型多人研究工作区 |
| Papilot（MIT, 500★） | 定位最接近，但主张「别读别写 .tex，只在 PDF 上干」，把作者降级成审稿人。**明确放弃源码，不是底座** |
| Ayakaleaf Pro（AGPL-3.0） | Overleaf CE + Pro 功能的服务端多用户栈，与单人定位相反 |
| OpenAI Prism | 2026-01 上线，2027-01-01 关停；官方迁移路线是「导出 zip，用 Codex 在本地文件夹上干」 |
| Overleaf | AI 是侧栏助手；免费 5 次/天。Standard+ 即将支持 MCP |
| TexGuardian / LMMs-Lab Writer | agent-native 本地项目，存活率极低 |

结论：agent-native + source-first + 单人这三件事同时成立的，目前只有该硬 fork 底座与 Simpleafy。差异化不来自功能表，来自**减法**和**写进工具的个人写作判断**。

## 7. 风险

1. **上游漂移**：上游 ultra active、squash merge；硬 fork 后修复靠按需 cherry-pick，删得越多冲突越少、能拿的也越少。
2. **减法先行**：M1 要删的量很大，删坏的风险靠质量闸门兜底；M1 结束时必须仍是一版可用、更简洁聚焦的单人写作应用。
3. **事后对账的窗口期**：越界改动在一轮进行中会短暂落盘，一轮中途编译可能看到越界状态（ADR-0004）。
4. **单 agent 依赖**：首版只保证 pi；pi 的 ACP 行为（是否发权限请求、写盘方式）变化会直接影响作用域契约。
5. **代码体量**：前端 `src` 约 124 万行、Rust crates 约 50 万行、`src-tauri` 约 38 万行 / 839 个 Tauri 命令。
6. **商标与 AGPL**：一旦公开发布，源码必须按 AGPL-3.0-or-later 公开，保留上游硬 fork 署名并更换独立应用图标（全量改名已按 ADR-0008 完成）。

## 8. 未验证

- 还没跑过任何 build / test（工具链已在 `mbp` 装好）。
- 删依赖后 `simpleafy-cli` 的 `server/`、`remote/` 能否干净移除，未确认。
- pi 在 ACP 下是否总会对写入发起权限请求，未实测。
- 小节 `Sym.from/to` 仍是标题语法跨度，供导航与重命名使用。Agent 范围解析复用该索引的标题位置与层级，扩展到下一同级或上级标题之前，覆盖正文及子小节。窄范围 turn 在快照验证后才发送，结束后自动撤回冻结区改动单元，并发冲突会明确报错。边界、排队与实测记录见 [Agent 范围与冻结区对账](docs/agent-edit-scope.md)。
- 「AI 在句子级差」的归因是结构推理，不是实测。便宜验证法：拿一篇已定稿论文，遮住原句让 AI 给候选，盲评接受率与改坏率。

## 9. 里程碑

每个里程碑结束都要能拿来写真论文。

1. **M1 清理**：跑通 dev build 并补 `docs/development.md` → 加 `upstream` remote → 质量闸门（`scripts/gate.sh` + ubuntu CI，删其余 workflow 与 dependabot）→ 改名 → 桩掉 `collab-live-bridge.ts`、删 collab 全家与 web → 其余减法（§4.2）→ M1 文档收尾与自动化检查全绿（不设实机验收卡点，用户后续验收意见另开新票，见 `docs/agents/workflow.md`）。**产出：简洁聚焦、关键功能都在的可用版本。**
2. **M2 作用域契约**：范围条、冻结区事后对账、越界报告、按改动单元审阅与逐个撤回（§3.1）。这是这个产品存在的原因。
3. **M3 写作深度功能**：句子轨建议 + 只标注、一致性检查、ML 会议投稿前检查（§4.3）。
