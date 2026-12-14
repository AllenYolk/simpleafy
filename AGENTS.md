# Simpleafy

单人 LaTeX 桌面工作区（Tauri、Rust、React），只支持 Apple Silicon Mac 和英文界面。源码以作者的本地文件为准。优先复用现有实现，仅在作者明确要求时重写。

- 开发前读 [交付流程](docs/agents/workflow.md)。在独立工作树按范围跑本地门禁，自主推分支、提 PR、合入 `main`。有票时先认领 Project #7 的 `Machine`，合入当轮设 `Done` 并清空 `Machine`，不改 issue，不等人工验收。
- 产品范围见 [SPEC](SPEC.md)。用 [术语表](GLOSSARY.md) 的命名，按[领域说明](docs/agents/domain.md)查相关 [ADR](docs/adr/)，冲突以 ADR 为准。
- 查票、建票和依赖见 [Issue tracker](docs/agents/issue-tracker.md)，分流见[标签](docs/agents/triage-labels.md)。批量建票后立即[同步并核对看板](docs/agents/project-sync.md)。换机见[多机配置](docs/agents/machines.md)。
- 环境、测试、性能测量和打包见[开发指南](docs/development.md)。这是 Oleafly `b062026` 的独立硬 fork。只向 `AllenYolk/simpleafy` 交付，`upstream` 仅供 `git cherry-pick -x`。
