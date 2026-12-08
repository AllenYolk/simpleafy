# 多机协同协议

> **Agent 自动化开发流程见 `docs/agents/workflow.md`**：自动化执行方在认领与交付时只读写 Project #7 的 `Machine` / `Status` 字段，不修改 issue 正文、不评论 issue、不改标签或指派人；**流程不设实机/体感/人工验收环节**（无需等本机或 `mini` 实机点击、体感确认或补跑实机复现/e2e），完成只看改动已进 `main` 且自动化检查与云端 CI 通过，合入后于同一回合直接更新 `Status=Done` 与清空 `Machine` 并回读，不因等验收而停在 `In Review`；用户后续验收意见另开新票。本文记录底层多机配置与手工协同脚本。

两台 Mac、一个 GitHub 账号、一个私有仓库。`assignee` 在两台机器上是同一个人，所以机器身份必须写进数据本身，不能靠认领人区分。分支也保留通用的 `feat/` `fix/` 前缀，所以**机器归属完全由 issue/PR 上的标签、Projects 字段、认领评论承载**——这就是为什么下面每一层都要落地，不能只留一层。

## 机器表

| id | 机器 | 平台 | 工作目录 |
|---|---|---|---|
| `mbp` | MMX MBP（本机） | macOS arm64 | `/Users/danhuang/workspace/simpleafy` |
| `mini` | MacMini | macOS arm64 | 首次在 mini 上开工时填这里 |

id 出现在标签 `machine:mbp`、Projects 的 `Machine` 字段、认领评论里。改名成本随 issue 数增长，趁现在只有两台定死。

每台机器在**自己的 clone** 里设一次（local config，不进仓库，两台各写各的）：

```bash
git config --local simpleafy.machine mbp    # MacMini 上写 mini
```

## 首次配置（每台机器一次）

1. `git config --local simpleafy.machine `mbp``（或 `mini`）。没有它，claim 脚本会拒绝工作。
2. `gh auth refresh -s project`——Projects 字段的读写要这个 scope，缺了它会报 `missing required scopes [project]`。授权一次即可，token 存在 keychain，两台机器各授权一次。
3. `gh repo set-default AllenYolk/simpleafy`——`gh` 解析远端时 `upstream` 优先于 `origin`，而本仓库有 `upstream` remote，不设的话裸 `gh issue` / `gh pr` 会打到 `Oleafly/Oleafly`。脚本不依赖这个设置：它们校验 `origin` 的 URL，并且每个调用都显式带 `-R AllenYolk/simpleafy`。

## 三层

### 1. 认领（一台机器，一个 issue）

同一个 issue 同一时刻只属于一台机器。一条命令写三处：

```bash
scripts/machine-claim.sh 12 --branch feat/12-scope-contract --next "先把冻结区判定写出来"
```

- **标签 `machine:<id>`**——权威。所有 skill（`/implement`、`/triage`、`/to-tickets`）都从 `gh issue view --json labels` 读，读不到 Projects 字段，所以标签必须是可机读的那一份。
- **Projects 的 `Machine` 字段 + `Status: In Progress`（看板 #7：https://github.com/users/AllenYolk/projects/7）**——镜像。人在看板里按机器分组才看得清；由同一个脚本写，不手工改。
- **一条认领评论**——带一行机读标记，人看不见，`scripts/machine-where.sh` 靠它把 issue 和分支接起来：

  ```
  <!-- simpleafy-claim machine=mbp branch=feat/12-scope-contract sha=4a1c9f2a9d31 at=2026-12-06T11:40:00Z -->
  ```

### 2. 干活期间：推送即存在

另一台机器唯一能看到的是 origin。**没推上去的提交，等于不存在**。

- 开工第一步永远是 `git fetch --prune origin`，然后从 `origin/main` 拉新分支。
- 收工前必须 `git push`。收不了尾就推一个 `wip:` 提交，别把未提交的改动留在机器上。
- 认领时分支还没推，脚本会打警告；那条警告出现就说明另一台机器现在看不到你的活。

### 3. 交接（换机器继续）

```bash
scripts/machine-release.sh 12 --next "下一步：diff 分块的 range 映射"
```

写一条交接评论（分支、sha、已做、下一步），摘掉 `machine:` 标签、清空 Projects 字段，issue 回到未认领。另一台机器：

```bash
git fetch --prune origin
git switch -c feat/12-scope-contract --track origin/feat/12-scope-contract
scripts/machine-claim.sh 12 --branch feat/12-scope-contract
```

**不要在两台机器上同时推进同一个 issue**。真发生了：谁的分支推到 origin，谁就是主线，另一台 `git reset --hard origin/<branch>`。

## 一眼看清：`scripts/machine-where.sh`

```
$ scripts/machine-where.sh
MBP (mbp)   2 件在飞
MINI (mini)  1 件在飞

ISSUE  机器  远端 HEAD     更新       分支 / 标题
#12    mbp   4a1c9f2a9d31  3 分钟前   feat/12-scope-contract · 作用域契约：冻结区与越界报告
#14    mini  —             2 天前     （未建分支）· i18n 砍到单语言
#17    mbp   ⚠ 未推送       1 小时前   feat/17-hunk-review · hunk 级 accept/reject

PR  机器  更新       分支 / 标题
#18 mbp   5 分钟前   feat/12-scope-contract · 作用域契约 v0
```

`⚠ 未推送` 就是你最需要的那一行：某台机器认领了、分支却没上去。

## 规矩（写给 agent 的）

1. 动 issue 前先看有没有 `machine:` 标签。有、且不是本机 → **不要动**：换一个 ticket，或先 release 再 claim 交接。
2. 每个 issue 至多一个 `machine:` 标签。
3. 认领、交接一律走脚本，不手写标签——Projects 字段靠它同步。
4. PR 必须写 `Machine: <id>` 那一行（模板里是必填项），并且挂上标签：

   ```bash
   gh pr create --label machine:mbp --fill
   ```

   `machine-where.sh` 先读标签，标签缺失时退回解析正文的 `Machine:` 行，所以两者缺一仍看得见归属。
5. 每台机器同时只在一个 issue 上 `In Progress`，做完再拿下一个。两台合计最多两个在飞，超出就是你忘了 release。
6. 卡住超过一天：release，并在评论里写清卡点，别让它占着机器。
