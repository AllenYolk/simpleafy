# AGENTS.md

simpleafy —— Oleafly 的硬 fork，单人 LaTeX 论文写作工作区（Tauri + Rust + React）。

- 产品方向：`SPEC.md`（一句话定义、作用域契约、KEEP/DROP 清单、M1–M3 里程碑）；术语见 `GLOSSARY.md`，取舍见 `docs/adr/`
- **Agent 开发与交付流程**：`docs/agents/workflow.md`（选票看 Project #7 `Machine`、独立工作树、定向测试、不设实机/体感验收卡点——完成只看进 `main` 与本地自动化检查通过、自主推送/建 PR/合并、合入后直接同步 `Status=Done` 并清 `Machine` 不停 `In Review`、用户后续验收意见另开新票、GitHub 写操作边界与批次汇报；云端 CI 暂停自动触发，保留手动入口）
- fork 体检数据：`docs/fork-audit-261206.md`（体量、耦合点、改名面，全为静态分析，未跑过 build）
- 底座基线：上游 `Oleafly/Oleafly` `b062026`（2026-12-06），AGPL-3.0-or-later
- 上游关系：硬 fork，不合回上游、不提 PR；`upstream` remote 只用于 cherry-pick（尚未添加，见 SPEC §9 第 1 步）
- 工具链：Node 22 + pnpm 11.9.0 + Rust 1.98.1；`pnpm dev` 起前端，`pnpm test` 跑 vitest
- 多机开发：两台 Mac，机器 id `mbp`（MMX MBP）/`mini`（MacMini），每台 clone 里设一次 `git config --local simpleafy.machine <id>`

## 开发原则

- **复用优先**：尽量沿用仓库已有的基础设施（快照与改动单元、检查点、preflight、索引与大纲、模板、编译管线、ACP 运行时等），只在作者明确要求的地方重新实现。要新写东西之前，先确认上游没有可改造的现成部件。
- 减法按 `SPEC.md` 与 `docs/adr/` 执行；有冲突以 ADR 为准。

## Agent skills

### Issue tracker

Issues live as GitHub issues in `AllenYolk/simpleafy` (private), managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default canonical roles, label string equal to its name: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` at the repo root plus `docs/adr/`. See `docs/agents/domain.md`.

### Workflow & Machines

- **Agent delivery workflow (authoritative for automated runs)**: pick tickets by checking GitHub Project #7's `Machine` field, mark `Machine` immediately on claim (clear if unused), develop in an isolated worktree with targeted tests, push/PR/merge to `main` once local automated checks pass (keep branches), then update Project #7 `Status` to `Done` and clear `Machine` in the same turn without commenting on or editing issues. **No hands-on / GUI / live-e2e acceptance gate**: ignore manual acceptance items in issue checklists (and historical `ready-for-human` labels used for manual verification); judge completion solely by code merged into `main` and local automated checks (lint, typecheck, unit/integration tests, build) passing, and never hold completed tickets in `In Review` waiting for acceptance. Cloud CI is manual-only; see `docs/agents/workflow.md` for the gate policy. User follow-up acceptance feedback opens new issues.
- **Multi-machine setup & scripts**: two Macs share one GitHub account (`mbp` / `mini`; additional `Machine` options may be added on Project #7). See `docs/agents/machines.md` and `docs/agents/project-sync.md`.
