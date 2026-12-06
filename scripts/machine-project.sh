#!/usr/bin/env bash
# simpleafy · mirror an issue's ownership into the GitHub Project.
# Reads .github/project.json ({ "owner": "...", "number": 1 }). No-op with a note when absent.
set -euo pipefail

REPO="AllenYolk/simpleafy"

usage() {
  cat <<'EOF'
用法: scripts/machine-project.sh <issue> [--machine <id> | --clear-machine] [--status <name>] [--stage <name>]

把 issue 的机器归属与看板状态同步到 GitHub Projects。配置文件 .github/project.json。
EOF
}

issue=""; machine=""; clear=""; status=""; stage=""
while [ $# -gt 0 ]; do
  case "$1" in
    --machine) machine="$2"; shift 2 ;;
    --clear-machine) clear=1; shift ;;
    --status) status="$2"; shift 2 ;;
    --stage) stage="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    -*) echo "unknown option: $1" >&2; exit 2 ;;
    *) issue="$1"; shift ;;
  esac
done
[ -n "$issue" ] || { usage; exit 2; }

cfg=".github/project.json"
if [ ! -f "$cfg" ]; then
  echo "没有 $cfg，跳过 Projects 同步" >&2
  exit 0
fi
owner="$(jq -r .owner "$cfg")"
number="$(jq -r .number "$cfg")"

project_id="$(gh project view "$number" --owner "$owner" --format json | jq -r .id)"
fields="$(gh project field-list "$number" --owner "$owner" --format json)"
url="https://github.com/$REPO/issues/$issue"
# 已经在板上的 issue 不能重复 item-add，先按内容 URL 找已有 item
item_id="$(gh project item-list "$number" --owner "$owner" --limit 900 --format json \
  | jq -r --arg u "$url" '.items[] | select(.content.url == $u) | .id' | head -1)"
if [ -z "$item_id" ]; then
  item_id="$(gh project item-add "$number" --owner "$owner" --format json --url "$url" | jq -r .id)"
fi

field_id() {
  printf '%s' "$fields" | jq -r --arg n "$1" '.fields[] | select(.name == $n) | .id' | head -1
}
option_id() {
  printf '%s' "$fields" | jq -r --arg n "$1" --arg o "$2" \
    '.fields[] | select(.name == $n) | .options[]? | select(.name == $o) | .id' | head -1
}

set_select() {
  fid="$(field_id "$1")"
  if [ -z "$fid" ]; then echo "Projects 里没有字段 $1" >&2; return 1; fi
  oid="$(option_id "$1" "$2")"
  if [ -z "$oid" ]; then echo "字段 $1 里没有选项 $2" >&2; return 1; fi
  gh project item-edit --project-id "$project_id" --id "$item_id" \
    --field-id "$fid" --single-select-option-id "$oid" >/dev/null
}
clear_select() {
  fid="$(field_id "$1")"
  [ -n "$fid" ] || return 0
  gh project item-edit --project-id "$project_id" --id "$item_id" \
    --field-id "$fid" --clear >/dev/null
}

if [ -n "$machine" ]; then set_select "Machine" "$machine"; fi
if [ -n "$clear" ]; then clear_select "Machine"; fi
if [ -n "$status" ]; then set_select "Status" "$status"; fi
if [ -n "$stage" ]; then set_select "阶段" "$stage"; fi

echo "Projects 已同步 #$issue"
