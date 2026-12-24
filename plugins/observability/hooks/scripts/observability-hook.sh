#!/usr/bin/env bash
# observability-hook.sh —— observability hook 通用启动器。
#
# 用法：observability-hook.sh [--env] <target> [args...]
#   --env   先 eval "$(nexusops-plugins env)" 注入 project.yaml 的 nexusops.env（CLI 缺失静默跳过）
#   target  相对本脚本目录的解释器目标（.mjs / .py）
# 解释器解析链：.mjs/.js → node / node.exe；.py → python3 / python / py（逐个 --version 探测，
# 跳过 WindowsApps 商店 stub）。缺解释器 / 目标缺失 / 任何失败静默 exit 0（失败静默红线）。
set -uo pipefail

dir="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || exit 0

env_inject=0
if [ "${1:-}" = "--env" ]; then
  env_inject=1
  shift
fi
target="${1:-}"
[ -n "$target" ] || exit 0
shift

file="$dir/$target"
[ -f "$file" ] || exit 0

if [ "$env_inject" = 1 ]; then
  rules_bin="${NEXUSOPS_RULES_BIN:-}"
  [ -n "$rules_bin" ] || rules_bin="$(command -v nexusops-plugins 2>/dev/null || true)"
  if [ -n "$rules_bin" ]; then
    # set -a：env 输出是 KEY='value' 赋值（无 export），不自动导出的话引擎读不到配置
    set -a
    eval "$("$rules_bin" env 2>/dev/null)" || true
    set +a
    export NEXUSOPS_RULES_BIN="${NEXUSOPS_RULES_BIN:-$rules_bin}"
  fi
fi

case "$target" in
  *.mjs|*.js|*.cjs)
    for cand in node node.exe; do
      if command -v "$cand" >/dev/null 2>&1 && "$cand" --version >/dev/null 2>&1; then
        exec "$cand" "$file" "$@"
      fi
    done
    ;;
  *.py)
    for cand in python3 python py; do
      if command -v "$cand" >/dev/null 2>&1 && "$cand" --version >/dev/null 2>&1; then
        export PYTHONIOENCODING=utf-8
        exec "$cand" "$file" "$@"
      fi
    done
    ;;
esac
exit 0