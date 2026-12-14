# Simpleafy 产品范围

术语见 [GLOSSARY](GLOSSARY.md)，取舍以生效的 [ADR](docs/adr/) 为准。M1 单人工作区、M2 作用域契约和 M3 写作与投稿检查均已落地。

## 1. 一句话定义

作者在本地写 LaTeX 论文，按需划定 AI 的修改范围，逐个审阅改动单元，越界修改在轮后撤回并报告。

## 2. 定位

- 单作者，源码是唯一真相来源。桌面端使用 Tauri、Rust、React，界面保持轻量、扁平。
- 只支持 Apple Silicon Mac 和英文界面（[ADR-0002](docs/adr/0002-macos-arm64-english-only.md)）。其他平台保留的代码分支不构成支持承诺。
- 项目可完全在本地使用。可选的单人多机同步限于 S3 兼容存储或 Dropbox，同一时间只启用一个后端。

## 3. 写作契约

### 3.1 作用域契约

范围条提供选区、小节、文件和整个项目。默认整个项目，无冻结区。窄范围绑定本次请求的源码快照，发送前验证，失效时要求重选。小节含正文与子小节，不跨文件展开 `\input`。意图只作提示。

CLI agent 自行写盘，权限请求能识别越界时先拒绝。每轮开始前拍项目快照，结束、失败或取消后都按改动单元对账。跨界单元整体撤回，范围内默认保留。并发编辑等导致无法安全撤回时明确报告，不覆盖作者改动。越界内容在轮中可能短暂落盘并被编译看到。

审阅卡先列越界报告与本轮摘要，再展示可逐项撤回的改动。已撤回的单元可在条件允许时选「仍然保留」，下一轮提示上轮撤回情况。执行权限与改动范围分开，项目快照无法撤销外部命令的副作用。见 [ADR-0004](docs/adr/0004-scope-contract-by-post-turn-reconciliation.md) 和[范围与执行权限](docs/agent-edit-scope.md)。

### 3.2 三条写作路径

| 粒度 | 入口 | 作者控制 |
| --- | --- | --- |
| 结构 | Agent 面板中的 CLI agent（ACP 接入 pi、codex、agy，优先保障 pi） | 限定范围，轮后逐项审阅 |
| 段落 | 选区改写（⌘L，需非空选区） | 就地比较一版替换，可重试，接受才应用 |
| 句子 | 句子轨建议或只标注 | 默认不采用，作者确认后自行选择 |

三轨共用扁平时间线。聚焦轮次展开，历史轮次折叠。段落和句子保留摘要、结果与源码锚点，指纹失配时提示变化，只打开文件。

### 3.3 句子与全文

- 句子轨先复述论证作用。作者确认后展开 2–3 个候选，标明理由及信息量、语气、长度变化。只标注模式只指出问题。
- 写作 AI 通道只做单次文本请求。选区与句子操作优先使用直连模型，未配置时可走已选 CLI agent。幽灵补全和手动、只读的一致性检查需直连。[ADR-0003](docs/adr/0003-cli-agents-plus-thin-writing-channel.md) 原定退回 pi，当前[路由](src/lib/ai-route.ts)取已配置的 CLI agent。

### 3.4 版本控制

长期版本依靠编译成功后的检查点与作者自己的 Git。一轮的快照只用于对账与审阅。云同步时项目文件和共享文献库冲突保留副本，设置冲突由作者选择保留本地、采用远端或稍后决定。

## 4. 功能范围

优先复用已有实现。

- **编辑与编译**  CodeMirror 源码编辑、项目搜索、大纲、补全、校对、可选 TexLab、文件树与移动时的路径更新、插图、Git 和终端。内置 Tectonic 与 Biber，可选本机 TeX。保留编译诊断、PDF 预览、双向 SyncTeX 和 latexdiff。
- **引用与投稿**  项目 `.bib`、共享 `library.bib`、Zotero 与引用插入。冻结期间拒绝写入，仍可核验。轮后先规整再只读核验，现有键不改名，冻结区的引用改写只报告（[ADR-0009](docs/adr/0009-citation-write-path-contract.md)）。投稿前检查覆盖匿名泄漏、引用、图、字体及会议页数和清单要求。
- **项目与同步**  新建空白项目、打开本地目录或导入，Overleaf 仅导入（[ADR-0005](docs/adr/0005-keep-a-trimmed-simpleafy-online.md)）。同步覆盖项目库、共享文献库与设置，排除外部目录。自动同步间隔至少一分钟，支持手动同步。CLI agent 活跃和冻结区对账未结清期间挂起相关同步（[ADR-0007](docs/adr/0007-restore-single-active-cloud-sync.md)）。
- **外部工具**  [CLI](docs/cli.md) 提供 `compile`、`check`、`lint`、`verify-bib` 和 `mcp`，daemon 与 install 仅作库（[ADR-0006](docs/adr/0006-keep-cli-daemon-and-install-as-libraries.md)）。六个[内置技能](src-tauri/resources/skills/)覆盖文献、BibTeX、编译、核实、审阅与投稿。

范围外包括多人实时协作、浏览器版、自托管服务器、自有账号、Google Drive、定时打包备份、自动更新、内置聊天 agent、独立研究任务、在线文献检索入口、会议倒计时、笔记与知识库、模板库、非 LaTeX 引擎、所见即所得、通用工具库、白板、幻灯片和多格式导出。段落或 `\item` 级范围、证据台账仍未纳入。

## 5. 仓库

`AllenYolk/simpleafy` 是 Oleafly `b062026` 的独立硬 fork（2026-12-06）。保留 [AGPL-3.0-or-later](LICENSE) 与 [NOTICE](NOTICE)。品牌和命名遵循 [ADR-0008](docs/adr/0008-complete-simpleafy-rebrand.md)。开发、验证和合并按[交付流程](docs/agents/workflow.md)执行。
