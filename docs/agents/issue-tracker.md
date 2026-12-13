# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues in **AllenYolk/simpleafy** (private). Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create -R AllenYolk/simpleafy --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **After creating a batch of issues, you must [sync Project #7 manually](project-sync.md#批量建票后必须手动同步-project-7).** Add any missing issues to the board, then run `scripts/project-sync.sh && scripts/project-sync.sh --check` once for the batch. Do not wait for the daily run.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (database id, as in **Blocking** below). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh issue create --blocked-by <n>,<n> ...` or `gh issue edit <child> --add-blocked-by <blocker>` (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). Where dependencies aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by` (open blockers only; 0 means startable). `gh issue view <n> --json blockedBy` also lists closed blockers, so filter it: `--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: post the explanation with `gh issue comment <number> --body "..."`, then `gh issue close <number>`. On an already-closed issue, `gh issue close --comment` drops the comment and still exits 0.

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.

This repo is an independent hard fork (see `NOTICE`; not a GitHub fork) — `origin` is `AllenYolk/simpleafy` and there is no `forked-from` marker, so `gh` should not default to the upstream parent. Even so, before the first `gh issue create` of a session, check the target with `gh repo view --json nameWithOwner`; if it is not `AllenYolk/simpleafy`, stop and confirm with the user.

Never file issues into the read-only `upstream` repository; always target `AllenYolk/simpleafy`. Upstream is read-only here: it is kept as a `upstream` remote for cherry-picking only (`git remote add upstream https://github.com/Simpleafy/Simpleafy.git`), never for issues or PRs.

## Board sync

Project #7 owns `Status` and `Machine`; follow `docs/agents/workflow.md` for delivery. `scripts/project-sync.sh` projects only milestones into `阶段`, preserving active claims and completed releases. Field ownership and automation: `docs/agents/project-sync.md`.

Every `gh` call in this repo passes `-R AllenYolk/simpleafy`. `gh` resolves the `upstream` remote before `origin`, so a bare `gh issue view 12` reads the `upstream` repository; run `gh repo set-default AllenYolk/simpleafy` once per clone.

## Machine claiming

Use the Project `Machine` field and the claiming sequence in `docs/agents/workflow.md`. Existing labels, remote branches and PRs are additional evidence of work: if another machine is already working a ticket, choose a different one even if its Project field is empty. Local machine identity and legacy manual scripts are documented in `docs/agents/machines.md`.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number>`, then `gh pr view <number> --comments` (off a TTY, `--comments` prints only the comments, not the body), and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: see **Blocking** under Conventions.
- **Frontier query**: list the map's open children (`gh issue list --state open`, scoped to the map's sub-issues / task list), drop any with an open blocker (see **Count open blockers**, or an open issue in the `Blocked by` line) or an assignee; first in map order wins.
- **Claim**: `gh issue edit <n> --add-assignee @me`, the session's first write.
- **Resolve**: `gh issue comment <n> --body "<answer>"`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.
