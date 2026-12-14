# 多机配置与交接

两台 Mac 共用 GitHub 账号，按 [Project #7](https://github.com/users/AllenYolk/projects/7) 的 `Machine` 区分机器。每个 clone 配置一次。

- `git config --local simpleafy.machine <id>`。MMX MBP 用 `mbp`，Mac Mini 用 `mini`。其他环境取看板单选项原名。
- `gh repo set-default AllenYolk/simpleafy`。看板读写缺少 `project` 权限时用 `gh auth refresh -s project`。
- `scripts/machine-project.sh` 需显式传机器名，可用 `git config --local --get simpleafy.machine` 读取。认领和释放见[交付流程](workflow.md)。

交接前把进度提交并推到 `origin`，交代分支、SHA、下一步，再清空 `Machine`。接手方确认空闲、认领后 fetch 并从远端分支继续。发现分叉先保留双方提交，避免覆盖。

旧版 `machine-claim.sh` 和 `machine-release.sh` 会写标签和评论，自动交付禁用。`machine-where.sh` 读旧标记，不能判断当前归属。
