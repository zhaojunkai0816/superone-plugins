#!/usr/bin/env bash
# delivery-guard.sh —— 交付工作空间守卫的薄启动器。
#
# 只做三件事：定位脚本目录、读 stdin、按廉价预检分流；检测逻辑在 delivery-guard.mjs。
# 失败静默：缺 node / 非目标事件一律 exit 0，不阻塞宿主（失败静默红线）。
# 预检分支与引擎的检查一一对应（delivery / docs）；引擎加检查时同步加分支，否则规则静默失效。
#
# 用法（由 hooks.json 调用）：
#   delivery-guard.sh file      交付卡 / docs 写盘后检查
#   delivery-guard.sh commit    git commit 成功后核对 Task trailer
set -uo pipefail

mode="${1:-file}"
dir="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || exit 0

payload="$(cat)"

case "$mode" in
  file)
    printf '%s' "$payload" | grep -Eq '\.claude[/\\]+delivery[/\\]+|[/\\]+docs[/\\]+' || exit 0
    ;;
  commit)
    printf '%s' "$payload" | grep -Eq 'git[^"]*commit' || exit 0
    ;;
  *)
    exit 0
    ;;
esac

node_bin=""
for cand in node node.exe; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" --version >/dev/null 2>&1; then
    node_bin="$cand"
    break
  fi
done
[ -n "$node_bin" ] || exit 0

printf '%s' "$payload" | exec "$node_bin" "$dir/delivery-guard.mjs" "$mode"