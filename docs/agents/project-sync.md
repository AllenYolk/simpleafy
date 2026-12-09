# 看板阶段同步

`Status` 与 `Machine` 由 Project #7 持有，按 [Agent 交付流程](workflow.md)认领、推进和收尾。历史 issue 标签用于追溯；同步任务保留这两个 Project 字段，避免擦掉新认领或给已完成事项重新填入机器。交付流程不设实机/人工验收卡点：只要改动已进 `main` 且自动化检查通过，就直接将 `Status` 设为 `Done` 并清空 `Machine`，不因等待实机验收或历史 `ready-for-human` 标签而停留在 `In Review`；用户后续验收意见另开新票。

`scripts/project-sync.sh` 只把 issue milestone 映射到看板的 `阶段`：M0→基线、M1→清理、M2→核心、M3→打磨。没有 milestone 或没有匹配阶段时保留原值。优先级、看板成员和 issue 本身保持不变。

## 检查和执行

```bash
scripts/project-sync.sh --check     # 阶段无差异时退出 0，有差异时退出 1
scripts/project-sync.sh             # 只更新有差异的阶段
scripts/project-sync.sh --issue 20  # 只处理一张票
```

认领与收尾后，回读 Project 的 `Status` / `Machine`；阶段同步完成以 `--check` 退出 0 为准。

## 自动化

配置在 `.github/project.json`。`.github/workflows/project-sync.yml` 在 issue 事件、每日 03:17 UTC 及手动触发时同步阶段。它使用带 `repo` + `project` scope 的仓库 secret `PROJECT_TOKEN`；未配置时跳过并记录 warning。

同步只处理已在板上的事项。新票用 `scripts/machine-project.sh` 或看板 UI 加入，避免把上游继承的所有 issue 自动搬进板。

所有 `gh issue` 调用显式使用 `-R AllenYolk/simpleafy`，避免本仓库的 `upstream` remote 把操作导向 Simpleafy。`gh repo set-default AllenYolk/simpleafy` 可设置本地默认值，但不替代脚本中的显式仓库参数。
