# 看板同步：issue → GitHub Project

看板是 issue 的**投影**，不是第二份真相。issue 的状态与标签变了，看板跟着变；反过来不成立。

- 配置：`.github/project.json`（`owner` + `number`）
- 脚本：`scripts/project-sync.sh`（幂等，只写有差异的字段）
- 自动化：`.github/workflows/project-sync.yml`（issue 事件 + 每日兜底 + 手动）

## 字段归属

| 字段 | 谁决定 | 规则 |
|---|---|---|
| `Status` | issue | 已关闭 → `Done`；有 `ready-for-human` 标签 → `In Review`；有 `machine:<id>` 标签 → `In Progress`；否则 `Todo` |
| `Machine` | issue 标签 | `machine:<id>` → 同名选项；没有标签 → 清空 |
| `阶段` | issue 的 milestone | `M0`→基线，`M1`→清理，`M2`→核心，`M3`→打磨；没有 milestone → 不动 |
| `优先级` | 人 | 同步从不读写 |
| 看板成员 | 人 | 同步从不增删 item；新票用 `scripts/machine-project.sh <issue>` 或看板 UI 加 |

手改看板上的 `Status` / `Machine` / `阶段` 会在下一次同步被覆盖——要改就改 issue。

## 怎么用

```bash
scripts/project-sync.sh --check     # 只报告差异；有差异时退出码 1
scripts/project-sync.sh             # 写入
scripts/project-sync.sh --issue 20  # 只同步一张票
```

改票状态的顺序永远是：**先动 issue**（关票 / 加减标签 / 改 milestone），**再跑同步**。不要直接改看板。

## 自动化

`.github/workflows/project-sync.yml` 在 issue 的 opened / closed / reopened / labeled / unlabeled / milestoned / demilestoned 事件上跑一次，另有每日 03:17 UTC 的兜底与 `workflow_dispatch`。

它需要仓库 secret `PROJECT_TOKEN`：一个 classic PAT，带 `repo` + `project` scope（`GITHUB_TOKEN` 写不了用户级 Projects）。没配 secret 时 job 直接跳过并留一条 warning，不会把 CI 刷红。

## 为什么不自动把票加到看板

仓库里还有几百个从上游继承来的 issue（#393 之后）。自动同步会把它们全搬上板。板上只有 M0–M3 的票，成员关系由人维护。

## M1 期间的例外

`docs/agents/machines.md` 说"每台机器同时只在一个 issue 上 `In Progress`"。M1 清理阶段是单机并行（多个子代理各推一个 worktree），`mbp` 会同时持有多张票；这条规则的本意是防两台机器撞车，所以只要 `machine:mbp` 标签在，`mini` 就不要碰这些票。

## gh 默认仓库的坑

`gh` 解析仓库时 `upstream` 优先于 `origin`。本仓库有 `upstream` remote（#12 加的），所以任何不带 `-R` 的 `gh issue` / `gh pr` 调用都会打到 `Oleafly/Oleafly`。每个 clone 必须跑一次：

```bash
gh repo set-default AllenYolk/simpleafy   # 写进 .git/config 的 remote.origin.gh-resolved=base
```

`scripts/machine-*.sh` 与 `scripts/project-sync.sh` 里所有调用都显式带 `-R AllenYolk/simpleafy`，不依赖这个设置。
