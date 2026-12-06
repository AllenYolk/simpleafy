#!/usr/bin/env bash
# simpleafy · reconcile the GitHub Project board from the issues.
#
# The board is a projection of the issues, never a second source of truth:
#   issue state         -> Status
#   machine:<id> label  -> Machine
#   milestone           -> 阶段
# 优先级 and board membership stay human-owned and are never touched here.
#
# Usage:
#   scripts/project-sync.sh            # apply
#   scripts/project-sync.sh --check    # report drift, exit 1 when the board is stale
#   scripts/project-sync.sh --issue 20 # only one issue
set -euo pipefail

REPO="${SIMPLEAFY_REPO:-AllenYolk/simpleafy}"
STATUS_FIELD="Status"
MACHINE_FIELD="Machine"
STAGE_FIELD="阶段"

usage() {
  cat <<'EOF'
用法: scripts/project-sync.sh [--check] [--issue <n>]

把 issue 的状态与标签投影到 GitHub Projects 看板（.github/project.json）。

  --check    只报告差异，有差异时退出码 1，不写看板
  --issue    只处理一个 issue

字段归属：Status / Machine / 阶段 由 issue 决定；优先级与看板成员由人维护，本脚本不碰。
EOF
}

check=0
only=""
while [ $# -gt 0 ]; do
  case "$1" in
    --check) check=1; shift ;;
    --issue) only="${2:-}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done
if [ -n "$only" ]; then
  case "$only" in *[!0-9]*) echo "--issue 需要 issue 编号" >&2; exit 2 ;; esac
fi

cfg=".github/project.json"
if [ ! -f "$cfg" ]; then
  echo "没有 ${cfg}，跳过看板同步" >&2
  exit 0
fi
owner="$(jq -r .owner "$cfg")"
number="$(jq -r .number "$cfg")"

for tool in gh jq; do
  command -v "$tool" >/dev/null 2>&1 || { echo "需要 $tool" >&2; exit 2; }
done

project_id="$(gh project view "$number" --owner "$owner" --format json | jq -r .id)"
fields="$(gh project field-list "$number" --owner "$owner" --format json)"
items="$(gh project item-list "$number" --owner "$owner" --limit 900 --format json)"
issues="$(gh issue list -R "$REPO" --state all --limit 500 --json number,state,labels,milestone)"

field_id() {
  printf '%s' "$fields" | jq -r --arg n "$1" '.fields[] | select(.name == $n) | .id' | head -1
}
option_id() {
  printf '%s' "$fields" | jq -r --arg n "$1" --arg o "$2" \
    '.fields[] | select(.name == $n) | .options[]? | select(.name == $o) | .id' | head -1
}

# One TSV row per field that has to change: field, item id, issue number, from, to.
plan="$(printf '%s' "$items" | jq -r \
  --arg repo "$REPO" --arg only "$only" --arg stage_field "$STAGE_FIELD" \
  --arg status_field "$STATUS_FIELD" --arg machine_field "$MACHINE_FIELD" \
  --argjson issues "$issues" '
  def stage_of($title):
    if $title == null then null
    elif ($title | startswith("M0")) then "基线"
    elif ($title | startswith("M1")) then "清理"
    elif ($title | startswith("M2")) then "核心"
    elif ($title | startswith("M3")) then "打磨"
    else null end;

  # The JSON from `project item-list --format json` is not trustworthy for field keys: gh
  # lowercases them (`Machine` arrives as `machine`) and mangles non-ASCII names (`阶段` arrives
  # as three U+FFFD plus `段`). Try the name, then its lowercase form, then the last character.
  def cur($it; $name):
    ( $it[$name]?
      // $it[($name | ascii_downcase)]?
      // ( [ ($it | to_entries[] | select((.key | endswith($name | .[-1:])) and ($name | explode | any(. > 127))) | .value) ] | first ) );

  ($issues | map({key: (.number | tostring), value: .}) | from_entries) as $ix
  | .items[]
  | select((.content.repository // "") == $repo)
  | select($only == "" or ((.content.number | tostring) == $only))
  | . as $it
  | $ix[($it.content.number | tostring)] as $iss
  | select($iss != null)
  | (($iss.labels // []) | map(.name)) as $labels
  | (($labels | map(select(startswith("machine:")) | ltrimstr("machine:")) | first) // null) as $machine
  | (if ($iss.state | ascii_downcase) == "closed" then "Done"
     elif ($labels | index("ready-for-human")) != null then "In Review"
     elif $machine != null then "In Progress"
     else "Todo" end) as $status
  | stage_of($iss.milestone.title? // null) as $stage
  | [ {field: $status_field, cur: cur($it; $status_field), want: $status},
      {field: $machine_field, cur: cur($it; $machine_field), want: $machine},
      {field: $stage_field, cur: cur($it; $stage_field), want: $stage} ]
  | .[]
  | select(.want != .cur)
  | select(.want != null or .field == $machine_field)
  | [ .field, $it.id, ($it.content.number | tostring), (.cur // "—"), (.want // "—") ] | @tsv
')"

if [ -z "$plan" ]; then
  echo "看板已是最新（${REPO} → project ${number}）"
  exit 0
fi

changed=0
while IFS="$(printf '\t')" read -r field item num cur want; do
  [ -n "$field" ] || continue
  changed=$((changed + 1))
  printf '%-6s %-8s %s → %s\n' "#$num" "$field" "$cur" "$want"
  if [ "$check" = 1 ]; then continue; fi
  fid="$(field_id "$field")"
  if [ -z "$fid" ]; then echo "看板里没有字段 $field" >&2; exit 1; fi
  if [ "$want" = "—" ]; then
    gh project item-edit --project-id "$project_id" --id "$item" --field-id "$fid" --clear >/dev/null
  else
    oid="$(option_id "$field" "$want")"
    if [ -z "$oid" ]; then echo "字段 $field 里没有选项 $want" >&2; exit 1; fi
    gh project item-edit --project-id "$project_id" --id "$item" \
      --field-id "$fid" --single-select-option-id "$oid" >/dev/null
  fi
done <<EOF
$plan
EOF

if [ "$check" = 1 ]; then
  echo "看板落后 ${changed} 处（--check，未写入）" >&2
  exit 1
fi
echo "已同步 ${changed} 处（${REPO} → project ${number}）"
