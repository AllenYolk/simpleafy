# Agent 开发与交付流程

适用于在任意机器（`mbp` / `mini` 或后续新增环境）上由 agent 接力推进 simpleafy 开发的标准流程。规则以本文件为准；看板字段底层细节见 `docs/agents/project-sync.md`，多机基础配置见 `docs/agents/machines.md`。

**批量创建 issue 后，建票人必须立即[手动同步 Project #7](project-sync.md#批量建票后必须手动同步-project-7)**，确认本批票已入板且阶段正确后再交接。不要等每日任务。

## 1. 挑票与认领（Project #7 `Machine` 字段）

1. **先看看板再挑票**：开始任何开发前，只读查询 GitHub Project #7（`AllenYolk` 名下）中 open 的 issue 及其 `Machine` 字段：
   ```bash
   gh project item-list 7 --owner AllenYolk --limit 200 --format json
   ```
   **凡是已被其他机器标走的 issue 一律不碰。**
2. **认领同一时刻立刻标 `Machine`**：选定本批要做的 issue 后，写代码前第一件事就是把它们的 `Machine` 字段标成本机，并回读确认：
   ```bash
   scripts/machine-project.sh <issue> --machine <machine-id>
   ```
   - 当前两台 Mac 的机器 id 为 `mbp`（MMX MBP）和 `mini`（MacMini）；用户后续可能在看板 `Machine` 单选字段新增其他取值（如 `codex cloud`），`scripts/machine-project.sh` 按选项名称动态查找，不需要改脚本。
   - **释放未动工的预占**：如果预标了某个 issue 但本轮没有动工，必须立刻清空它的 `Machine` 字段释放出来，避免阻塞其他机器：
     ```bash
     scripts/machine-project.sh <issue> --clear-machine
     ```

## 2. 开发与验证

1. **独立工作树开发**：所有改动都在任务自己的 git worktree 和特性分支里完成，**不动主工作目录**（`main` 所在目录），也**不碰 `~/workspace/simpleafy-ws/` 下已有的工作树**。
2. **单任务顺序推进、跑定向测试**：避免多任务并行和反复跑全量测试导致机器过热与风扇噪音；开发期间优先跑受影响模块的定向 `vitest`、`tsc --noEmit`、`biome lint` 与 `pnpm i18n:validate`。
3. **本地提交**：每个 issue 至少一个清晰、独立的本地提交，按仓库正常门禁提交（pre-commit 门禁照常执行，不要为了反复确认而额外重复跑全量）。

### 云端 CI 暂停自动触发（2026-12-11）

为节省 GitHub Actions 额度，`.github/workflows/ci.yml` 仅保留 `workflow_dispatch`，push / PR 不再自动运行 CI。按受影响范围在 Mac 上运行本地自动化门禁：`scripts/gate.sh --frontend`、`scripts/gate.sh --rust`，或完整的 `scripts/gate.sh`；纯文档 / 工作流配置改动运行对应的定向检查。完成与合并不等待未触发的云端检查，历史 issue 中的云端 CI 要求也按此规则执行。需要云端检查时显式运行 `gh workflow run ci.yml -R AllenYolk/simpleafy`；若已手动触发，则仍须等该次检查通过。看板同步 `Project sync` 不受影响。恢复自动 CI 时，在 `ci.yml` 中恢复 push / PR 触发器，并同步更新本节。

### 完成判定规则：不设实机/体感验收卡点

- **撤销所有实机验收条件**：任何 issue（含历史已建票）验收标准中凡要求实机操作、启动原生 GUI 手动点击、体感确认、在另一台机器（如 `mini`）补跑实机复现、或实机运行 Playwright / e2e 的条目，**一律不作为完成卡点**；今后开发流程不设实机验收环节。
- **完成只看两点**：判断一条票是否完成，只看① 改动是否已合入 `main`；② 受影响范围的本地自动化检查（lint、i18n、类型检查、单测/集成测试、构建）是否通过；云端检查按上节策略执行。
- **不因等验收而停在 `In Review`**：满足上述条件即判定完成，直接按 §4 将 Project #7 的 `Status` 改成 `Done`、清空 `Machine` 并回读确认，**不因为等实机验收或人工验收而停留在 `In Review`**。历史 issue 上残留的 `ready-for-human` 标签不构成等待实机验收的理由（按 §5 边界不改 issue 正文和标签）。
- **用户后续验收意见另开新票**：用户会在自己有空时统一实机验收并提出新意见；所有后续验收意见一律**另开新票**，不阻塞也不回退已完成事项。

## 3. 推送、建 PR 与合并

1. **执行方自主完成交付闭环**：确认分支相对最新 `origin/main` 无落后（若落后则先 rebase 并重跑受影响的定向测试），直接推送特性分支到 `origin`，用 `gh pr create -R AllenYolk/simpleafy --base main --head <branch>` 创建正式 PR（非 draft）。
   - 注意：本仓库存在 `upstream` remote，`gh` 默认可能优先解析上游；所有 `gh` 命令必须显式带 `-R AllenYolk/simpleafy`，绝不向 `upstream` 远端仓库提 PR 或 issue。
   - PR 正文里只写 issue 编号与改动要点，**不要使用 `Closes #` / `Fixes #` 等会在合并时自动关闭 issue 的关键词**。
2. **检查通过后合并**：本地自动化门禁通过后检查 PR；云端 CI 仅在显式触发时等待，不为没有云端检查的 PR 补跑 Actions：
   - 本地检查及已触发的云端检查全部通过，且与 `main` 无冲突 → 直接合并，优先用 **merge commit**（`gh pr merge <pr> -R AllenYolk/simpleafy --merge`，保留每个 issue 的独立提交）；若仓库不允许 merge commit 再退回 squash。
   - 任何检查失败、超时未完或出现冲突 → **不合并**，将失败项与日志要点回报给用户。
3. **保留分支，及时清理空闲工作树**：不加 `--delete-branch`，保留远端与本地分支。确认提交已推送、没有未提交或未跟踪的工作、没有进程使用目录后，用 `git worktree remove` 移除已交付或不再需要的工作树。构建和测试仍在使用的目录等进程退出后再处理；可复用的 Rust 依赖缓存只保留一份，放在工作树之外，不为每轮开发累积重复 target、dist 和临时测试产物。

## 4. 合入后更新看板（同一回合收尾）

只要改动已合入 `main` 且按 §2 策略通过自动化检查，即判定完成——**不因等待实机/体感/人工验收而停在 `In Review`**。PR 合入 `main` 后，**在同一个回合内**把这批已合入的 issue 在 Project #7 上收尾并回读确认，不要留着旧状态等用户发现：

1. 将每个已合入 issue 的 `Status` 改成 `Done`。
2. 同时清空这批 issue 的 `Machine` 字段（`--clear-machine`）。
3. 回读 Project #7 确认每条的 `Status` 与 `Machine` 均已生效。

```bash
scripts/machine-project.sh <issue> --status "Done" --clear-machine
```

> 批量更新多条时注意 GitHub GraphQL 速率限制：先一次性拉取项目/字段/条目 ID，再间隔 1–2 秒调用 `gh project item-edit`，避免循环重复拉全表触发限流。

## 5. GitHub 写操作边界

除上述明确的 PR 操作及 Project #7 的 `Machine` / `Status` 字段外：

- **不修改 issue 正文、不评论 issue**
- **不改 issue 的状态（不关票）、标签、指派人**
- **不动 Project #7 的其他字段**（如 `阶段`、`优先级` 等）
- **不直接推送 `main`，不改主工作目录**

## 6. 每批完成后的汇报清单

每完成一批并收尾后，在最终回复里明确写清：

1. **做了哪些 issue**（编号、标题与改动要点）
2. **提交 id** 与 **PR 链接 / 合并提交 id**
3. **测试与 CI 真实输出**（定向测试结果、本地门禁；云端 CI 未触发时如实标明，已触发时报告最终状态）
4. **`Machine` 与 `Status` 的更新结果**（改前/改后值及回读确认，含标记/释放时间）
