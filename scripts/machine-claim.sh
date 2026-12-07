#!/usr/bin/env bash
# simpleafy · claim an issue for this machine.
# Writes three places: the machine:<id> label (authoritative), the Projects Machine + Status
# fields (mirror), and a claim comment carrying a machine-readable marker.
set -euo pipefail

REPO="AllenYolk/simpleafy"
MACHINES="mbp mini"

usage() {
  cat <<'EOF'
用法: scripts/machine-claim.sh <issue> [--branch <name>] [--machine <id>] [--next "<下一步>"]

  --branch   正在开发的分支；给了就检查它有没有推到 origin
  --machine  机器 id；默认读 git config --local simpleafy.machine
  --next     下一步做什么，写进评论，换机器时用得上

机器 id: mbp (MMX MBP) / mini (MacMini)
EOF
}

issue=""; branch=""; machine=""; next=""
while [ $# -gt 0 ]; do
  case "$1" in
    --branch) branch="$2"; shift 2 ;;
    --machine) machine="$2"; shift 2 ;;
    --next) next="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    -*) echo "unknown option: $1" >&2; exit 2 ;;
    *) issue="$1"; shift ;;
  esac
done

[ -n "$issue" ] || { usage; exit 2; }
case "$issue" in *[!0-9]*) echo "issue 必须是数字编号" >&2; exit 2 ;; esac

if [ -z "$machine" ]; then
  machine="$(git config --local simpleafy.machine || true)"
fi

known=""
for m in $MACHINES; do
  if [ "$m" = "$machine" ]; then known=1; fi
done
if [ -z "$known" ]; then
  echo "machine id 必须是 $MACHINES 之一；当前是 '$machine'" >&2
  echo "先设一次: git config --local simpleafy.machine mbp" >&2
  exit 2
fi

# gh resolves `upstream` before `origin`, so every call below passes -R explicitly and the
# guard checks the clone instead of gh's guess.
origin_url="$(git config --get remote.origin.url || true)"
case "$origin_url" in
  *AllenYolk/simpleafy*) ;;
  *) echo "origin 是 ${origin_url:-（未设）}，预期 ${REPO}" >&2; exit 2 ;;
esac

# Read ownership before any writes and stop if it cannot be verified.
labels="$(gh issue view "$issue" -R "$REPO" --json labels --jq '.labels[].name')"
for l in $labels; do
  case "$l" in
    machine:*)
      if [ "$l" != "machine:$machine" ]; then
        echo "#$issue 已由 ${l#machine:} 认领；请先按交接流程 release，不能直接改为 ${machine}。" >&2
        exit 1
      fi
      ;;
  esac
done

gh label create "machine:$machine" -R "$REPO" >/dev/null 2>&1 || true
gh issue edit "$issue" -R "$REPO" --add-label "machine:$machine" >/dev/null

sha="$(git rev-parse --short=12 HEAD)"
note=""
if [ -n "$branch" ]; then
  sha="$(git rev-parse --short=12 "$branch" 2>/dev/null || git rev-parse --short=12 HEAD)"
  remote="$(git ls-remote --heads origin "refs/heads/$branch" 2>/dev/null | cut -f1 || true)"
  if [ -z "$remote" ]; then
    note="> **分支还没推到 origin** —— 另一台机器现在看不到这些提交。收工前务必 push。"
  elif [ "$remote" != "$(git rev-parse "$branch" 2>/dev/null || echo none)" ]; then
    note="> **本地比 origin 新** —— 有未推送的提交，换机器前先 push。"
  fi
fi

now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
body="$(cat <<EOF
**已认领：$machine**

- 机器：$machine
- 分支：${branch:-（未建）}
- 提交：$sha
- 下一步：${next:-（未写）}

$note

<!-- simpleafy-claim machine=$machine branch=$branch sha=$sha at=$now -->
EOF
)"
gh issue comment "$issue" -R "$REPO" --body "$body" >/dev/null

if [ -f .github/project.json ]; then
  scripts/machine-project.sh "$issue" --machine "$machine" --status "In Progress" \
    || echo "Projects 同步失败（见上）；标签与评论已写好。" >&2
else
  echo "提示：还没有 .github/project.json，Projects 字段暂不同步。" >&2
fi

echo "已认领 #${issue} → ${machine}（分支 ${branch:-未建}，提交 ${sha}）"
