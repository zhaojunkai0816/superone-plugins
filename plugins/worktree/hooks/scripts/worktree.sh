#!/usr/bin/env bash
# worktree.sh —— worktree hook 启动器。
#
# 只做解释器解析链 + nexusops-plugins env 注入 + exec Python 引擎；逻辑全在 worktree_hook.py。
# nexusops-plugins env 提供 project.yaml/project.local.yaml 的 nexusops.env（WORKTREE_* 配置）。
# Python 缺失静默 exit 0（失败静默红线）。用法：worktree.sh prewrite|session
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
py_bin=""
for cand in python3 python py; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" --version >/dev/null 2>&1; then
    py_bin="$cand"
    break
  fi
done
[ -n "$py_bin" ] || exit 0
exec "$py_bin" "${dir}/worktree_hook.py" "$mode"
