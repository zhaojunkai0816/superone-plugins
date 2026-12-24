#!/usr/bin/env bash
# requirement-guard.sh —— 需求/契约文档 PostToolUse 守卫薄启动器。
#
# 只做三件事：定位脚本目录、读 stdin、按目标路径预检；检查逻辑在 requirement-guard.mjs。
# 失败静默：缺 node / 非目标路径 / CLI 缺失一律 exit 0，不阻塞宿主（失败静默红线）。
#
# 用法（由 hooks.json 调用）：
#   requirement-guard.sh
set -uo pipefail

dir="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || exit 0
payload="$(cat)"

# 廉价预检：只处理 docs/requirements、docs/spec 与 features 新契约路径下的写入。
printf '%s' "$payload" | grep -Eq '[/\\](docs[/\\]+(requirements|spec)|features)[/\\]' || exit 0

node_bin=""
for cand in node node.exe; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" --version >/dev/null 2>&1; then
    node_bin="$cand"
    break
  fi
done
[ -n "$node_bin" ] || exit 0

printf '%s' "$payload" | exec "$node_bin" "$dir/requirement-guard.mjs"