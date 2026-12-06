#!/usr/bin/env bash
# simpleafy · where is everything? Which machine holds which issue/PR, and is the branch pushed?
set -euo pipefail

REPO="AllenYolk/simpleafy"
fetch=1
if [ "${1:-}" = "--no-fetch" ]; then fetch=0; fi

# gh resolves `upstream` before `origin`, so every call below passes -R explicitly and the
# guard checks the clone instead of gh's guess.
origin_url="$(git config --get remote.origin.url || true)"
case "$origin_url" in
  *AllenYolk/simpleafy*) ;;
  *) echo "origin 是 ${origin_url:-（未设）}，预期 ${REPO}" >&2; exit 2 ;;
esac

if [ "$fetch" = 1 ]; then
  git fetch --prune --quiet origin || echo "警告：git fetch 失败，远端 HEAD 可能过时" >&2
fi

CLAIM='[.comments[]?.body // "" | (try capture("simpleafy-claim machine=(?<m>[^ ]+) branch=(?<b>[^ ]*) sha=(?<s>[^ >]+)") catch null) | select(. != null)] | last // {}'

ROWS="$(gh issue list -R "$REPO" --state open --limit 200 \
  --json number,title,labels,comments,updatedAt \
  --jq ".[] | select(any(.labels[]?; .name | startswith(\"machine:\")))
        | ($CLAIM) as \$c
        | [ (.number|tostring),
            ([.labels[]? | select(.name | startswith(\"machine:\")) | .name | ltrimstr(\"machine:\")] | join(\",\")),
            \$c.b, \$c.s, .updatedAt, .title ] | @tsv")"

echo "== 在飞的 issue =="
if [ -z "$ROWS" ]; then
  echo "（没有 issue 被认领）"
else
  printf '%-6s %-5s %-12s %-5s %s\n' ISSUE 机器 远端HEAD 更新 分支·标题
  while IFS=$'\t' read -r num mach br sha upd title; do
    if [ -z "$num" ]; then continue; fi
    head="—"
    if [ -n "$br" ]; then
      remote="$(git ls-remote --heads origin "refs/heads/$br" 2>/dev/null | cut -f1 || true)"
      if [ -z "$remote" ]; then
        head="未推送!"
      else
        head="$(printf '%s' "$remote" | cut -c1-12)"
        local_sha="$(git rev-parse "$br" 2>/dev/null || true)"
        if [ -n "$local_sha" ] && [ "$local_sha" != "$remote" ]; then head="$head↑"; fi
      fi
    fi
    printf '%-6s %-5s %-12s %-5s %s · %s\n' "#$num" "$mach" "$head" \
      "$(printf '%s' "$upd" | cut -c6-10)" "${br:-（未建分支）}" "$title"
  done <<< "$ROWS"
fi

echo
echo "== 在飞的 PR =="
PROWS="$(gh pr list -R "$REPO" --state open --limit 100 \
  --json number,title,headRefName,labels,updatedAt,body \
  --jq '.[] | ([.labels[]? | select(.name | startswith("machine:")) | .name | ltrimstr("machine:")] | join(",")) as $l | (([.body // "" | (try capture("Machine: *[^a-zA-Z]*(?<m>[a-z]+)") catch null) | select(. != null) | .m] | last) // "") as $b | (if ($l | length) > 0 then $l else $b end) as $m | select(($m | length) > 0) | [(.number|tostring), $m, .headRefName, (.updatedAt|.[5:10]), .title] | @tsv')"
if [ -z "$PROWS" ]; then
  echo "（没有标机器归属的 PR：既没有 machine:<id> 标签，正文也没有 Machine: 行）"
else
  printf '%-6s %-5s %-5s %s\n' PR 机器 更新 分支·标题
  while IFS=$'\t' read -r num mach br upd title; do
    if [ -z "$num" ]; then continue; fi
    printf '%-6s %-5s %-5s %s · %s\n' "#$num" "${mach:-?}" "$upd" "$br" "$title"
  done <<< "$PROWS"
fi
