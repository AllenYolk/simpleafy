#!/usr/bin/env bash
# simpleafy · release an issue from this machine: handoff comment, drop the label, clear the field.
set -euo pipefail

REPO="AllenYolk/simpleafy"
MARKER='[.comments[]?.body // "" | (try capture("simpleafy-claim machine=(?<m>[^ ]+) branch=(?<b>[^ ]*) sha=(?<s>[^ >]+)") catch null) | select(. != null)] | last // {}'

usage() {
  cat <<'EOF'
用法: scripts/machine-release.sh <issue> [--next "<交接说明>"] [--status <看板状态>]

写一条交接评论（分支、sha、下一步），摘掉 machine: 标签，清空 Projects 的 Machine 字段。
  --next    接手的人需要知道的东西
  --status  顺便把看板状态改成这个（例如 Ready / Blocked）；默认不动
EOF
}

issue=""; next=""; status=""
while [ $# -gt 0 ]; do
  case "$1" in
    --next) next="$2"; shift 2 ;;
    --status) status="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    -*) echo "unknown option: $1" >&2; exit 2 ;;
    *) issue="$1"; shift ;;
  esac
done

[ -n "$issue" ] || { usage; exit 2; }
case "$issue" in *[!0-9]*) echo "issue 必须是数字编号" >&2; exit 2 ;; esac

# gh resolves `upstream` before `origin`, so every call below passes -R explicitly and the
# guard checks the clone instead of gh's guess.
origin_url="$(git config --get remote.origin.url || true)"
case "$origin_url" in
  *AllenYolk/simpleafy*) ;;
  *) echo "origin 是 ${origin_url:-（未设）}，预期 ${REPO}" >&2; exit 2 ;;
esac

json="$(gh issue view "$issue" -R "$REPO" --json labels,comments)"
machine="$(printf '%s' "$json" | jq -r '[.labels[].name | select(startswith("machine:")) | ltrimstr("machine:")] | join(",")')"
if [ -z "$machine" ]; then
  echo "#$issue 现在不归任何机器（没有 machine: 标签），无需 release。" >&2
  exit 0
fi
branch="$(printf '%s' "$json" | jq -r "$MARKER | .b // \"\"")"
sha="$(printf '%s' "$json" | jq -r "$MARKER | .s // \"\"")"
now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

body="$(cat <<EOF
**交接：从 $machine 释放**

- 机器：$machine
- 分支：${branch:-（未建）}
- 最近提交：${sha:-—}
- 下一步：${next:-（未写）}

换机器继续：

    git fetch --prune origin
    git switch -c ${branch:-<branch>} --track origin/${branch:-<branch>}
    scripts/machine-claim.sh $issue --branch ${branch:-<branch>}

<!-- simpleafy-release machine=$machine branch=$branch sha=$sha at=$now -->
EOF
)"
gh issue comment "$issue" -R "$REPO" --body "$body" >/dev/null

for l in $(printf '%s' "$json" | jq -r '.labels[].name | select(startswith("machine:"))'); do
  gh issue edit "$issue" -R "$REPO" --remove-label "$l" >/dev/null
done

if [ -f .github/project.json ]; then
  if [ -n "$status" ]; then
    scripts/machine-project.sh "$issue" --clear-machine --status "$status" \
      || echo "Projects 同步失败（见上）。" >&2
  else
    scripts/machine-project.sh "$issue" --clear-machine \
      || echo "Projects 同步失败（见上）。" >&2
  fi
else
  echo "提示：还没有 .github/project.json，Projects 字段暂不同步。" >&2
fi

echo "已释放 #${issue}（原机器 ${machine}）"
