# 只支持 macOS arm64，界面只留英文

simpleafy 只给作者本人在两台 Apple Silicon Mac 上用，所以只构建、测试 macOS arm64，界面只保留英文（`en` 是 i18n 类型生成的唯一来源，其他 21 个 locale 已有缺 key）。上游的 Windows / Linux 代码分支不主动删除——删它们只会扩大 cherry-pick 冲突面——但不再构建、测试或保证可用；release 流水线与 updater 一并去掉，本地 `pnpm tauri build` 出未签名 .app。

## Consequences

- 看到 Windows / Linux 专属代码不要以为它可用，也不要为它补测试。
- 新增界面文字直接写英文 key，不再维护翻译。
