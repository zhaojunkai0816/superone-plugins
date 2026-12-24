#!/usr/bin/env bash
# handoff.sh —— guardian 交接启动器（解释器解析链 + nexusops-plugins env 注入；逻辑全在 handoff.mjs）。
#
# nexusops-plugins env 提供 project.yaml / project.local.yaml 的 nexusops.env（HANDOFF_* 配置）。
# 用法：handoff.sh new <slug> | validate <file> | prompt <file> | spawn <file> [--force] | release <file> | status [dir] | lineage [dir]
set -uo pipefail
dir="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || exit 1
rules_bin="${NEXUSOPS_RULES_BIN:-}"
[ -n "$rules_bin" ] || rules_bin="$(command -v nexusops-plugins 2>/dev/null || true)"
if [ -n "$rules_bin" ]; then
  # set -a：env 输出是 KEY='value' 赋值（无 export），不自动导出的话引擎读不到配置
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
if [ -z "$node_bin" ]; then
  echo "handoff: 未找到可用 node（需要 Node ≥ 24）" >&2
  exit 1
fi
exec "$node_bin" "${dir}/handoff.mjs" "$@"