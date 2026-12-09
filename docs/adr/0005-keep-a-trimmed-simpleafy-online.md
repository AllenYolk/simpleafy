# 保留裁剪版的 simpleafy-online

#27 要求 Overleaf 只留导入。字面上这意味着连 `crates/simpleafy-online` 一起删掉，但导入链依赖它：`realtime::connection` 建连后要 `fetch_project` 才能把项目拉下来，`simpleafy-net` 也已经搬进这个 crate。所以保留 crate，只把内容削到导入这一条链——`live` 只剩 `rest`，`sync` 只剩导入切片，登录、会话、模板、协作链接、git token 全部删除。

## Considered Options

- 整包删除并把导入所需的几十行搬进 `src-tauri`：少一个 crate，但要在 `src-tauri` 里重建 cookie 会话与重试逻辑，等于把同一份代码换个位置维护。
- 保留 `live`/`sync` 的完整实现但不再暴露命令：留着死代码，闸门的 dead-code 检查会红。

## Consequences

- `simpleafy-online` 仍然是一个可独立编译的库 crate，但它只服务导入，不再是"Overleaf 集成"的代名词。
- #17 的字面清单里写着删 `online`，与本决定冲突；以本 ADR 为准，#17 上已留评论说明。
- 将来若连导入也去掉，这个 crate 就可以整体删除，届时本 ADR 作废。
