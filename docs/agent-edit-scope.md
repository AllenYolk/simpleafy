# Agent 范围与冻结区对账

## 捕获与发送

范围条为一条请求保存源码快照。点击同一档可重新捕获，移动光标不会改变已选范围。

| 档位 | 边界 |
| --- | --- |
| Selection | 需选中非空白源码。选区改写也须先选文本。 |
| Section | 从选区起点或光标所在小节的标题开始，含正文及子小节，止于下一同级或上级标题、`\end{document}` 或文件尾。须有与缓冲区一致的大纲。 |
| File | 当前项目文件的整个缓冲区，允许空文件。 |
| Project | 默认档，清除窄范围。无效的窄范围不会自动扩大。 |

窄范围只覆盖当前文件，不展开 `\input`。排队、编辑队列、选区交接和发送失败恢复均保留原快照。窄范围消息不能通过 Send now 插入另一轮。发送前先保存并重读目标文本，变化时保留消息并要求重选。

IPC 的可选 `scope` 传递类型、路径、原文 UTF-16 半开区间、文本与标签，保留 LF / CRLF 坐标。省略表示整个项目。后端按轮前快照再校验并转为 UTF-8 字节区间，快照不完整、文本变化或字符边界无效时拒发。

冻结区标记随本地编辑移动。同一轮切回源码文件时，编辑器只在内容仍一致时恢复标记位置。授权和标签始终以捕获时为准。

## 对账与审阅

能识别的越界权限请求会被提前拒绝。CLI agent 可直接写盘，轮中编译仍可能读到临时改动。按 [ADR-0004](adr/0004-scope-contract-by-post-turn-reconciliation.md)，成功、失败或取消都要在发送结束事件前对账。

- 目标文件按改动单元的原文跨度判断，跨界整体撤回，两端插入允许保留。命令、公式、引用键同样处理。其他文件的增删改按整文件撤回，排除构建产物。
- 自动撤回与编译、检查点写入串行，发布项目变化通知。并发冲突、重叠轮次、无法比对或写回时保留现场并报错，取消也要报告。
- 审阅卡列出越界撤回项和未解决文件。可逐项审阅、撤回，或在快照仍适用时选「仍然保留」。下一轮会提示此前的越界撤回。

## CLI agent 的执行权限

权限菜单按 CLI 实际能力显示。Codex 未选模式且提供 Auto review 时默认选它。可信项目选择 Full access 须系统确认。未连接时先连接并保留草稿，不自动发送。

- Allow for this session 仅当前连接有效。Remember for this project 只在本机为该项目与 agent 记忆，切回普通模式可取消。撤销文件夹信任会清除授权并断开会话。写作 AI、后台任务和子会话不继承授权。
- Full access 可免逐次确认执行命令、联网、修改项目外文件。项目快照无法撤销这些外部副作用。项目内仍执行冻结区对账、文献库冻结和逐项审阅。

## 验证

[范围解析](../src/lib/edit-scope.test.ts)、[冻结区映射](../src/components/editor/cm/frozen-scope.test.ts)、[浏览器交互](../e2e/tests/153-acp-scope-browser.spec.ts)和 [ACP 对账](../src-tauri/src/acp/tests/review.rs)分别覆盖捕获、定位、排队和实际写盘。

2026-12-08 在 mini 上用 pi 1.8.0 / pi-acp 0.0.34 验证了小节修改与轮后撤回。两处越界均撤回，范围内修改保留。测试使用 Tauri MockRuntime，未启动原生窗口。

可选复测需将 `SIMPLEAFY_LIVE_SCOPE_AGENT` 指向隔离 HOME 与会话目录的已认证 Pi ACP 启动脚本，再运行 `cargo test -p simpleafy-desktop --lib live_pi_frozen_region_reconciliation -- --ignored --test-threads=1`。可用 `SIMPLEAFY_LIVE_SCOPE_REPORT` 指定脱敏结果路径。
