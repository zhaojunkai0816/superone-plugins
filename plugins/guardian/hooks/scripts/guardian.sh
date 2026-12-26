#!/usr/bin/env bash
# guardian.sh —— guardian 失败循环哨兵入口。
#
# 只做解释器解析链 + nexusops-plugins env 注入 + exec Node 引擎；哨兵逻辑全在 guardian.mjs。
# nexusops-plugins env 提供（project.yaml/project.local.yaml 的 nexusops.env）GUARDIAN_LOOP_THRESHOLD 等配置。
# Node 缺失静默 exit 0（失败静默红线）。用法：guardian.sh postok|failure|prompt|session
set -uo pipefail
dir="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || exit 0
mode="${1:-}"
rules_bin="${NEXUSOPS_RULES_BIN:-}"
[ -n "$rules_bin" ] || rules_bin="$(command -v nexusops-plugins 2>/dev/null || true)"
if [ -n "$rules_bin" ]; then
  set -a
  eval "$("$rules_bin" env 2>/dev/null)" || true
  set +a
  export NEXUSOPS_RULES_BIN="${NEXUSOPS_RULES_BIN:-$rules_bin}"
fi
node_bin=""
for cand in node node.exe; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" --version >/dev/null 2>&1; then
    node_bin="$cand"
    break
  fi
done
[ -n "$node_bin" ] || exit 0
exec "$node_bin" "${dir}/guardian.mjs" "$mode"
