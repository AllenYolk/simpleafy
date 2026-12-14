# Agent 开发与交付流程

本文件是自动化交付的准则。仓库操作只针对 `AllenYolk/simpleafy`，`gh issue`、`gh pr`、`gh workflow` 显式传 `-R AllenYolk/simpleafy`。交付只写特性分支、对应 PR 和 Project #7 的 `Machine`、`Status`。禁止直推 `main`、改动或评论 issue（含状态、标签、指派人）、改其他看板字段。批量建票另按[同步流程](project-sync.md)立即入板核对。

## 认领

1. 开发前查 `gh project item-list 7 --owner AllenYolk --limit 900 --format json`，对照[开放 issue 与依赖](issue-tracker.md)。跳过已完成、其他机器认领或已有他人分支、PR 在推进的票。
2. 选票后、动工前立即执行 `scripts/machine-project.sh <编号> --machine <机器名>`，重查确认归属。机器名见[多机配置](machines.md)。未开工的预占立即用 `scripts/machine-project.sh <编号> --clear-machine` 释放。

## 开发与验证

- 从最新 `origin/main` 在任务专用 worktree 和特性分支开发。保留主目录和 `~/workspace/simpleafy-ws/` 下已有工作树原状。
- 一次推进一项，先跑定向测试。每票至少一个独立提交，照常执行 pre-commit，避免重复全量测试。
- 按范围跑本地门禁。前端用 `scripts/gate.sh --frontend`（lint、i18n、类型、构建、Vitest），Rust 用 `scripts/gate.sh --rust`（fmt、clippy、nextest），两端都改用 `scripts/gate.sh`。纯文档或工作流改动做对应定向检查。
- `ci.yml` 仅手动触发。无需为 push 或 PR 补跑 Actions。若手动运行 `gh workflow run ci.yml -R AllenYolk/simpleafy`，须等该次通过。看板同步独立运行。

## 合并与收尾

1. 推送前执行 `git fetch origin main`。若落后，先 rebase 到 `origin/main` 并重跑受影响检查。推特性分支到 `origin`，自主创建面向 `main` 的正式 PR。正文只列相关票号与改动要点，禁用自动关票关键词。
2. 本地门禁和已触发的云端检查通过、无冲突后直接合并。优先 merge commit，仓库禁用时才 squash。检查失败、超时未完或有冲突时不合并，报告阻塞与日志要点。
3. 合入当轮将每票设为 `Done`、清空 `Machine` 并回读确认。单票用 `scripts/machine-project.sh <编号> --status Done --clear-machine`。批量可一次查齐项目、字段和条目 ID，间隔 1–2 秒调用 `gh project item-edit`，避免反复拉全表。
4. 保留本地和远端分支。确认已推送、工作树干净且无进程占用后，用 `git worktree remove` 清理闲置任务工作树。Rust 依赖缓存只在工作树外共享一份。
5. 汇报票号、标题、改动、提交与合并 SHA、PR 链接、测试结果和云端 CI 状态，以及认领和释放时间、字段前后值与回读结果。

完成以合入 `main` 且通过上述检查为准。历史清单中的实机、体感、GUI、跨机复现、在线 e2e 和 `ready-for-human` 均不阻塞交付。别停在 `In Review` 等验收，后续反馈另开票。
