# Issue tracker

需求和工单使用私有仓库 `AllenYolk/simpleafy` 的 GitHub Issues。所有 `gh issue` 命令显式传 `-R AllenYolk/simpleafy`。禁止向上游建票。

- 查票用 `gh issue view <编号> -R AllenYolk/simpleafy --json number,title,body,labels,comments,blockedBy`。列票用 `gh issue list -R AllenYolk/simpleafy --state open`，按需加 `--label`。
- 以 GitHub 原生依赖为准。`gh api repos/AllenYolk/simpleafy/issues/<编号> --jq .issue_dependencies_summary.blocked_by` 为 0 才无开放阻塞项。`blockedBy` 也包含已关闭项。
- 受托建票时，首次先用 `gh repo view --json nameWithOwner` 核对目标，不符则停止建票并与用户确认。用 `gh issue create -R AllenYolk/simpleafy --title "…" --body-file -`，按需加 `--parent <父票>`、`--blocked-by <编号列表>`。不支持原生关系时在正文首行写 `Part of #…` 或 `Blocked by: #…`。
- 批量建票后立即[手动同步并逐票核对 Project #7](project-sync.md#批量建票后必须手动同步-project-7)。分流见[标签](triage-labels.md)，认领和写入边界见[交付流程](workflow.md)。

**PRs as a request surface: no.**
