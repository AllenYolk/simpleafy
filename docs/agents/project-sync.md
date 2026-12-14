# 看板阶段同步

[Project #7](https://github.com/users/AllenYolk/projects/7) 的 `Machine` 和 `Status` 由[交付流程](workflow.md)维护。`scripts/project-sync.sh` 只将 milestone 前缀 M0、M1、M2、M3 分别映射到「阶段」的基线、清理、核心、打磨。无匹配时保留原值。

## 批量建票后必须手动同步 Project #7

建票人每批结束立即在仓库根目录完成以下步骤，再交接。

1. 逐张核对票号。缺票用 `scripts/machine-project.sh <编号>` 入板，只传编号，不认领。
2. 整批执行一次 `scripts/project-sync.sh && scripts/project-sync.sh --check`。
3. 确认退出码为 0 并逐票核对阶段。`--check` 只检查已入板项，差异返回 1，无法发现漏票。失败时补齐或排障后重试，仍有问题则报告票号和原因。

`--issue <编号>` 可限定单票。看板配置见 [project.json](../../.github/project.json)。[Project sync](../../.github/workflows/project-sync.yml) 支持手动触发和每日兜底。`PROJECT_TOKEN` 未设置时警告并跳过，已设置但缺少 `repo`、`project` 权限时同步会失败。
