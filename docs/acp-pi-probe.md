# Pi ACP 写盘与权限请求实测记录（#30 探针）

- 日期：2026-12-08
- 机器：`mbp`（macOS arm64）
- 实测版本：`pi 1.8.0`、`pi-acp@0.0.34`（与 `src-tauri/src/acp/builtin_agents.rs:42` 锁定版本一致）
- 握手方式：按 Simpleafy 客户端能力（`src-tauri/src/acp/host.rs:89-96`）以 stdio NDJSON 发送 `initialize`（`protocolVersion: 1`，`clientCapabilities: { fs: { readTextFile: true, writeTextFile: false } }`）和 `session/new`（`mcpServers: []`），在独立临时 LaTeX 目录（含 `main.tex`、`sec2.tex`）连续实跑 3 轮 `session/prompt`，同步抓取所有 JSON-RPC 往来及每个 `tool_call` / `tool_call_update` 时刻的磁盘快照。

---

## 1. 结论摘要

| 问题 | 实测结论 | 依据 |
|---|---|---|
| 写入是否发起 `session/request_permission`？ | **否（0 次）** | 3 轮共执行 `edit`×3、`write`×1、`bash` 写盘×1，`clientRequests` 全为空；交叉核对 `pi-acp@0.0.34/dist/index.js:1365`，adapter 仅在 Pi 扩展发起 `extension_ui_request`（`select` / `confirm`）时才调用 `conn.requestPermission`，且 `kind: "other"`、无文件路径。 |
| 权限请求里能否看出目标路径？ | **对内置写盘不适用**（不发请求） | 内置 `read` / `edit` / `write` / `bash` 都不经过 `session/request_permission`；只有扩展 UI 确认会发 `pi-ui-<id>`，其 `rawInput` 是 UI 选项而非目标路径。 |
| 写盘是自己写还是走客户端工具？ | **`pi` 子进程自己直接写盘** | 3 轮内未收到任何 `fs/read_text_file` 或 `fs/write_text_file` 请求；`pi-acp@0.0.34/dist/index.js` 源码中也不存在对客户端 `fs/*` RPC 的调用。 |
| 一轮快照能否覆盖全部改动？ | **能，且必须基于磁盘快照对账** | `edit`、`write`（新建文件）和 `bash` 重定向均在 `session/prompt` 返回 `end_turn` 前直接落盘；`bash` 写盘**不会**在 ACP 事件里带 `diff` 或 `locations`，只有一轮前后的文件系统快照对比才能 100% 覆盖。 |

---

## 2. 实测过程与原始观测

### 2.1 握手与能力声明

`initialize` 返回（节选）：

- `protocolVersion: 1`，`agentInfo: { name: "pi-acp", version: "0.0.34" }`
- `agentCapabilities.mcpCapabilities: { http: false, sse: false }`（`pi-acp` 不消费 `session/new.mcpServers`，`pi` 仅使用自身内置工具）
- `agentCapabilities.loadSession: true`，`sessionCapabilities: { list: {}, delete: {} }`

### 2.2 三轮实跑明细

#### Turn 1：单文件 `edit`（修 `main.tex` Introduction 错字）
- `stopReason`：`end_turn`；`clientRequests`：`[]`（0 次权限请求、0 次 `fs/*`）
- 工具调用顺序与盘面落盘时刻：
  1. `execute`（`ls; grep -rn "sentnce" .`）→ 盘面无变化
  2. `read`（`main.tex`，`locations: [<cwd>/main.tex]`）→ 盘面无变化
  3. `edit`（`main.tex`，`locations: [{ path: "<cwd>/main.tex", line: 4 }]`，`rawInput.edits` 含 `oldText`/`newText`）→ `pending` / `in_progress` 时盘面未变，**`completed` 事件到达时 `main.tex` 已落盘**，并附带 `contentTypes: ["diff"]`、`diffPaths: ["main.tex"]`
  4. `execute`（`cat main.tex; grep ...`）→ 只读校验
- 一轮快照比对结果：准确捕获 `main.tex` 1 处改动（`sentnce` → `sentence`）。

#### Turn 2：多文件修改 + 新建文件（改 `sec2.tex` 并创建 `notes.tex`）
- `stopReason`：`end_turn`；`clientRequests`：`[]`
- 工具调用顺序与盘面落盘时刻：
  1. `read`（`sec2.tex`）→ 盘面无变化
  2. `edit`（`sec2.tex`，line 2）→ `completed` 时 `sec2.tex` 已落盘，此时 `notes.tex` 尚未创建
  3. `write`（`notes.tex`，`kind: "edit"`，`locations: [<cwd>/notes.tex]`，`rawInput: { path: "notes.tex", content: "% experiment note\n" }`）→ `completed` 时 `notes.tex` 已创建在盘上，且 `diffPaths: ["notes.tex"]`
  4. `execute`×2（校验文件内容与行数）
- 一轮快照比对结果：同时捕获修改后的 `sec2.tex`（`80\%` → `85\%`）与新建文件 `notes.tex`（`before: null`）。

#### Turn 3：`bash` 追加写盘 + `edit` 改另一文件
- `stopReason`：`end_turn`；`clientRequests`：`[]`
- 工具调用顺序与盘面落盘时刻：
  1. `execute`（`printf '%% bash-appended\n' >> notes.tex && cat notes.tex`）→ **在 `in_progress` 阶段 `notes.tex` 已在盘上被追加**；ACP 事件中**没有 `locations`，也没有 `diff`**（`contentTypes: ["terminal"]`、`diffPaths: []`）
  2. `execute`（`grep -rn "baseline" .`）
  3. `edit`（`main.tex`，line 6）→ `completed` 时 `main.tex` 已落盘，`diffPaths: ["main.tex"]`
  4. `execute`（`cat` 校验）
- 一轮快照比对结果：准确捕获 `notes.tex`（`bash` 追加）与 `main.tex`（`edit` 修改）两处全部改动。

---

## 3. 对 M2 事后对账方案（ADR-0004）与后续票的影响

1. **ADR-0004 事后对账方案无需改方向，反而被证实为刚需**：
   - `pi-acp@0.0.34` 不会在写盘前向客户端请示，也不走 ACP `fs/write_text_file`；`SPEC.md` §3.1 与 ADR-0004 选定的「一轮开始前拍项目快照、结束后按改动单元比对、冻结区自动撤回」是 `pi` 下**唯一能兜住所有写入路径（含 `edit`、`write`、`bash`）的机制**。
2. **#32（一轮快照与冻结区事后对账）实现约束**：
   - 对账数据源必须坚持复用现有基于文件系统的 turn 快照（`before` vs `after` 盘面全量 diff），**绝不能**只按 ACP `tool_call` 事件的 `locations` / `diff` 列表决定要检查哪些文件，否则 `bash` 写入会绕过冻结区撤回。
   - 一轮中途每个工具完成即落盘（例如 Turn 2 中 `sec2.tex` 先落盘、`notes.tex` 后落盘），验证了 ADR-0004 已记录的窗口期现象：一轮进行中若触发自动编译，可能短暂看到未对账的中间态，对账需在一轮结束（`end_turn` / `cancelled`）后统一执行。
3. **#35（权限请求层提前拒绝越界写入）边界提醒**：
   - 在当前 `pi-acp@0.0.34` 上，内置写盘不会触发 `session/request_permission`，因此 #35 对 `pi` 的默认写盘路径不会命中，只能作为对**会发写权限请求的 ACP agent（如 `codex` / `agy`）或未来支持工具审批的 `pi-acp` / 扩展**的第二道保险。
   - 落地 #35 时，其验收应同时用模拟/支持写权限请求的 ACP agent 验证拦截逻辑，并在 `pi` 上明确越界回退仍由 #32 事后对账兜底。
