# 初始阶段内部命名策略（已由 ADR-0008 取代）

状态：**已取代（Superseded by [ADR-0008](0008-complete-simpleafy-rebrand.md)）**

Simpleafy 最初从上游硬 fork（见 `NOTICE`）切出并执行 M1 大规模减法期间，曾暂时只替换用户可见的应用身份（`Simpleafy`、`io.github.allenyolk.simpleafy`、`~/.simpleafy`、`simpleafy` CLI），而保留内部包名与环境变量以减小早期裁剪期的改动面，同时明确约定在仓库定型前完成一次全量改名。

现 M1–M3 与单活云同步均已落地，仓库按 [ADR-0008](0008-complete-simpleafy-rebrand.md) 完成全量内部改名与文档重写，本 ADR 正式作废。
