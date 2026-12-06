# 只改用户可见身份，内部 oleafly 命名保留

simpleafy 是 Oleafly 的硬 fork，上游修复按需 `git cherry-pick -x` 拉回（不定期跟进，不合 merge）。全量改名（约 39,000 处 / 3,335 文件）会让几乎每个上游 commit 都无法干净 cherry-pick，所以只改用户看得见的身份——productName、bundle id、窗口标题、数据目录、deep-link scheme、CLI 二进制名、MCP 名——crate 名 `oleafly-*`、环境变量 `OLEAFLY_*` 与其他内部标识符一律保留。

## Consequences

- 代码里大量出现 `oleafly` 是刻意的，不要"顺手"改名。
- 改过的用户可见身份让 simpleafy 能与正版 Oleafly 同机共存（数据目录不撞），便于对比。
- 编译写进论文项目的产物（`.oleafly/`、`_oleafly_entry.tex`、`.oleafly-latexmkrc`）也暂不改名，但必须被 gitignore 且排除在投稿包之外。
- 这是自用阶段的取舍：**公开发布之前必须做一次全量改名**，届时本 ADR 作废（superseded）。
- 上游 cherry-pick 时保留 `-x` 生成的 "(cherry picked from commit …)" 行，作为追溯依据。
