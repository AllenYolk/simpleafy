# CLI 的 daemon 与 install 保留为库

#18 的验收标准是把 CLI 收窄到 `check`/`lint`/`mcp`/`compile`，并删除 `daemon` 与 `install`。子命令确实摘掉了，但两个模块不能整个删：`src-tauri` 仍然直接调用 `daemon::paths::helper_paths`、`daemon::lock::HelperLock`、`daemon::acp_task::credential_files` 与 `install::windows`。删掉它们等于让应用去重新实现一套 helper 路径解析、文件锁与凭据文件约定。

所以做法是：`simpleafy daemon` 与 `simpleafy install` 不再是可见子命令，`daemon/` 与 `install/` 作为库留在 crate 里，并按当前调用面裁剪——helper host 注册表、客户端、通知、控制套接字、登录项、搜索目录与守护状态机都已删除。

## Considered Options

- 按字面删除两个模块，并让 `src-tauri` 改用别的方式拿 helper 路径与锁：要么复制逻辑，要么把这段代码搬进 `src-tauri`，两种都是在两处维护同一份约定。
- 保留模块但完全不动：会留下一大片没有调用方的代码，与 M1 的减法目标相悖。

## Consequences

- `crates/simpleafy-cli` 里仍有 `daemon/` 与 `install/`，但它们不再对应任何用户可见的命令。
- #18 的验收要按"可见子命令已收窄"来判，而不是按"目录已删除"来判；票上已留评论说明。
- 将来若 `src-tauri` 不再需要 helper 路径与锁，这两个模块就可以整体删除，届时本 ADR 作废。
