# simpleafy 产品 spec

日期：2026-12-06　状态：方向已定，尚未开工　底座：Oleafly 硬 fork

---

## 1. 一句话定义

> 一个本地 LaTeX 工作区：你划定范围，agent 只在范围内改，越界要报告；每次改动都能编译验证、按块审阅、一键回退。

单作者 + AI 的论文写作工具。源码是唯一真相来源，人始终能自己动手写字。

## 2. 定位

| 维度 | 取值 |
|---|---|
| 用户 | 黄一凡本人，先自用；是否推广以后再说 |
| 场景 | 单人写论文（ICLR/NeurIPS 类），不追求团队协作 |
| 格式 | LaTeX 优先；Typst 作为后期方向（语法树更干净，对结构化选区有利） |
| 形态 | 本地桌面应用（Tauri + Rust + React），文件在本地文件夹，无账号、无服务器 |
| 审美 | 轻量、扁平、少即是多；功能做减法，少数几处做深度 |

**明确不做**：多人实时协作、自托管服务器、账号体系、云同步、笔记库、知识库、模板市场、工具百宝箱。

## 3. 核心设计原则

### 3.1 作用域契约

问题的本质不是模型能力，是**授权范围**。「AI 一动就 chua 全改掉」的根因是它每次拿到的授权是整个文件。因此：

1. 每次修改必须先声明**范围**（选区 / 段落 / 小节 / 整文件 / 整项目）和**意图**（改错字 / 重写 / 挪位置 / 调格式）。
2. 范围外是**冻结区**。越界必须显式报告，禁止静默改动。
3. 选区按 **LaTeX 结构**（段落、item、环境、小节）而非字符边界；命令、公式、引用键属于不可随意改写区，与正文散文分开对待。
4. 大改动不给一个 800 行 diff，给**分块审阅 + 编译后 PDF 前后对比**。
5. 每次 AI 改动自动打点，可一键回到任意一点。

### 3.2 权限随粒度递减

| 轨道 | 粒度 | AI 权限 | 人的角色 |
|---|---|---|---|
| 结构轨 | 节、文件、挪动 | 可主动改 | 审 diff + 排版后对比 |
| 段落轨 | 重写、扩写、压缩 | 给方案，不落盘 | 选 |
| 句子轨 | 措辞、抠字 | 只提问题 + 候选，默认不动 | 改 |

越细的一层，AI 权限越小。

### 3.3 句子级为什么不能让 AI 写

逐句抠细节是判断密度最高的一层，AI 强的是生成、弱的是判断：

- 它缺判断的输入（这句在论证里的角色、前后呼应、审稿人会怎么挑），于是用平均学术腔填空——每次都改得更顺、更通用、更没信息量。
- 句子级改写最容易磨平作者声音，而声音正是抠细节的产物。
- 它没有「不改」这个默认，而抠细节的多数决定是「这句就这样」。

因此句子轨的机制是：给 2–3 个候选 + 每个一句话理由 + 标出改了什么（信息量 / 语气 / 长度），默认拒绝；**先让 AI 复述它理解的意图，复述不对就不看候选**；另设一档「只标注不改写」。AI 的力气挪到它擅长的**全文一致性检索**：术语不一致、claim 缺支撑、重复用词、被动语态堆积、前后表述矛盾。

### 3.4 版本控制

git 在底下，UI 不暴露 git 概念。每次 AI 改动是一个可回退点。理由：作者本人懂 git，不需要为「大众不懂 git」做妥协——那是另一个产品（Markdown/Word 层）的需求，混进来会让工具重新变胖。

## 4. 功能范围

### 4.1 保留并加深（KEEP）

- LaTeX 源码编辑器（CodeMirror）、视觉模式可选
- 编译管线（Tectonic 内置，可指定自有 TeX）
- PDF 预览 + 双向 SyncTeX 跳转
- agent 运行时（`oleafly-agent`）、ACP / CLI agent 接入、MCP
- 选区内联编辑（⌘L）+ 就地 diff
- 编译错误呈现
- checkpoint / 历史（`oleafly-history`）
- Git 面板（作者本人用）
- 内置终端（跑脚本与编译诊断）
- 引用与 .bib 管理、文献检索（arXiv / Semantic Scholar / Crossref / OpenAlex）
- Overleaf **导入**（搬旧项目用；不做双向同步）

### 4.2 删（减法，基于体检）

| 模块 | 体量 | 备注 |
|---|---|---|
| 实时协作（collab / live / server / online / forge / s3） | Rust 侧 drop 集合约 234,185 行（占 crates 47%）；前端 collab 62,107 行 | 定位相反，必删 |
| Notes | 98,851 行 / 428 文件 | 在 `settings.notes` 开关后 |
| 云同步 | 约 5,000 行 | 自用不需要，git + 自己的同步足够 |
| i18n（22 语言） | 431,814 行 | key 化，砍到单语言零调用点改动 |
| 工具库（47 个转换器） | 15,368 行 | 减到 2–3 个真会用的 |
| 模板市场（1,800+） | — | 只留自己投的 2–3 个会 |
| Quarto / Calepin / Markdown | — | LaTeX only |
| 导出全家桶（Word/EPUB/PPTX/PDF-UA/HTML） | — | 只留 PDF |
| 简历 / ATS 检查 | — | 与论文无关 |
| 白板、电子表格 | — | — |
| 双向 Overleaf 同步 | 5,269 行 / 29 命令 | 只留导入 |

| Computer Use（Cua Driver） | — | agent 操作外部应用，删 |
| 内置终端 | — | 保留（已定） |

### 4.3 加法（深度，第一优先级）

1. **hunk 级 accept/reject**——现状是 revert/redo（`src/components/ai/turns/turn-review-store.ts:248`），真正的 accept/reject 只在选区内联（`src/components/editor/cm/inline-ai/DiffActionBar.tsx`）和服务端支撑的 `features/collab/suggestions/`（单人不可用）。**这是要新写的第一刀。**
2. 作用域契约本身：范围 + 意图声明、冻结区、越界报告。
3. 结构化选区（LaTeX 结构单元而非字符）。
4. 排版后 PDF 前后对比（Papilot 的做法，方向对）。
5. 句子轨的建议模式 + 意图复述 + 「只标注不改写」。
6. 全文一致性检索（术语、claim 支撑、重复、矛盾）。
7. claim / 证据台账（`research/claims.md` 那种形态）。
8. 每次改动自动打点 + 一键回退。
9. 投稿前检查按自己的会议定制（盲审泄漏、格式、引用）。

## 5. 技术底座与仓库

| 项 | 值 |
|---|---|
| 上游 | github.com/Oleafly/Oleafly，AGPL-3.0-or-later |
| 本仓 | github.com/AllenYolk/simpleafy（private），非 GitHub fork（无 forked-from 标记） |
| 基线 | 上游 `b062026`（2026-12-06），完整 1398 commit + 标签，代码未改动 |
| upstream | clone 后自行 `git remote add upstream https://github.com/Oleafly/Oleafly.git`，仅用于 cherry-pick |
| 上游关系 | 硬 fork：不合回上游、不提 PR（上游 CLA 会永久授权维护者可闭源） |
| 许可义务 | 自用无义务；公开发布须保持 AGPL、给源码、保留 `NOTICE` 署名；不得使用 Oleafly 商标 |
| 改名面 | 约 39,000 处 `oleafly` / 3,335 文件，机械替换可行；需人工判断：updater pubkey、mirror 域名、ProgID `Oleafly.{ext}`、`oleafly-artifact:` scheme、`_oleafly_entry.tex`、`.oleafly-latexmkrc` |

### 减法的耦合点（体检实测）

- **后端两个汇聚点**：`oleafly-cli`（16 个 workspace 依赖，其中 collab / collab-protocol / live / online / forge 5 条指向 drop）、`src-tauri`（依赖 collab / collab-protocol / ot / online / live / forge / s3，dev-dep 还有 `oleafly-server`）。`core` / `agent` / `synctex` / `net` / `ot` / `s3` / `collab-protocol` 零 workspace 依赖。
- **前端一个 seam**：`src/lib/collab-live-bridge.ts`（465 行）被 48 个非测试文件引用，含 `store/files.ts`、`store/compile.ts`、`editor/CodeMirrorEditor.tsx`、`editor/diff/DiffView.tsx`。桩掉它，collab 的删除就不再跨切面。
- **中央接线文件**（减法会落在这里）：`App.tsx`(1,452)、`store/pane-layout.ts`(532)、`contributions/{index,tabs,commands}.tsx`、`layout/{CommandPalette,SettingsModal,TopToolbar}.tsx`、`store/settings.ts`(2,514)。
- 删 `oleafly-server` 后，93 个 nextest 目标里 62 个是它的；清掉 `src-tauri/src/collab/*` 之前 `cargo test` 编不过。

## 6. 竞品与差异化依据

| 产品 | 判断 |
|---|---|
| Oleafly | 底座。source-first 且已 agent 化，但方向是全能型研究工作区 |
| Papilot（MIT, 500★） | 定位最接近，但产品主张是「别读别写 .tex，只在 PDF 上干」——把作者降级成审稿人；人类要动手得回 Overleaf。**明确放弃源码，不是底座** |
| Ayakaleaf Pro（AGPL-3.0） | Overleaf CE + Pro 功能的服务端多用户 Docker 栈，与单人定位相反；且其「复刻商业版功能」的授权干净度存疑 |
| OpenAI Prism | 2026-01 上线，2027-01-01 关停；官方迁移路线是「导出 zip，用 Codex 在本地文件夹上干」 |
| Overleaf | AI 是侧栏助手；免费 5 次/天。Standard+ 即将支持 MCP |
| TexGuardian / LMMs-Lab Writer | agent-native 本地项目，存活率极低（两天弃坑 / 半年停更） |

结论：agent-native + source-first + 单人这三件事同时成立的，目前只有 Oleafly 及其 fork。差异化不来自功能表，来自**减法**和**写进工具的个人写作判断**。

## 7. 风险

1. **上游漂移**：上游自称 ultra active、squash merge。硬 fork 后不合 merge，编译器/编辑器修复靠 cherry-pick，会有长期摩擦。
2. **单人维护面**：22-job CI（3 OS 真实 app e2e 分片）、10 个 workflow、3 个 vendored crate、6 个 pnpm patch、5 个 toolchain 拉取脚本。fork 后 CI 必须大幅砍。
3. **代码体量**：前端 `src` 4,237 文件 / 1,239,403 行（非测试 810,854）；Rust crates 495,881 行；`src-tauri` 384,324 行 / 839 个 Tauri 命令。
4. **商标**：名字 `simpleafy` 与 Oleafly 共享 `leaf` 词根。自用无影响；公开发布时有混淆风险，届时改名是常量级替换。
5. **AGPL**：一旦公开发布或做成服务，源码必须随之公开。

## 8. 未验证

- 体检全部是静态分析，**没跑过任何 build / test**。
- 删依赖后 `oleafly-cli` 的 `server/`、`remote/` 能否编译，未确认。
- Oleafly 与 Papilot 的实际交互手感没实测（只读了官网、README 与源码结构）。
- 「AI 在句子级差」的归因是结构推理，不是实测。便宜验证法：拿一篇已定稿论文，遮住原句让 AI 给改写候选，盲评接受率与改坏率，据此判断差在措辞、逻辑还是分寸。
- Typst 何时进入未定。

## 9. 建议的第一刀顺序

1. clone `AllenYolk/simpleafy`，加 `upstream` remote，跑通 dev build（拿到能用的自己版本）。
2. 改名：productName / bundle id / CLI 名 / 数据目录 / MCP 名，保留 LICENSE 与 NOTICE。
3. 桩掉 `src/lib/collab-live-bridge.ts`，删 Notes + collab + cloud，砍 i18n 到单语言。
4. 实现 hunk 级 accept/reject + 作用域契约的最小版本（范围声明 + 冻结区 + 越界报告）。
5. 句子轨建议模式。
6. 全文一致性检索。

前 3 步是清理，4–6 步才是这个产品真正存在的原因。
