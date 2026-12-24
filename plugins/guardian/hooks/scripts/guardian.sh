#!/usr/bin/env bash
# guardian.sh —— guardian 过程守卫入口。
#
# 只做解释器解析链 + nexusops-plugins env 注入 + exec Node 引擎；哨兵逻辑全在 guardian.mjs。
# nexusops-plugins env 提供（project.yaml/project.local.yaml 的 nexusops.env） GUARDIAN_LOOP_THRESHOLD / GUARDIAN_CONCURRENCY_MODE / GUARDIAN_CONTEXT_MODE 等机器私有配置；
# Node 缺失静默 exit 0（失败静默红线）。用法：guardian.sh prewrite|postok|failure|prompt|session|context|precompact|end|subguard|subagent
set -uo pipefail
dir="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || exit 0
mode="${1:-}"
# subguard 挂在所有高频读/执行工具上：主会话没有 agent_id 时在 shell 层直接快退，不启 Node、不读配置
subguard_payload=""
if [ "$mode" = "subguard" ]; then
  subguard_payload="$(cat)"
  case "$subguard_payload" in
    *'"agent_id":""'* | *'"agent_id":null'*) exit 0 ;;
    *'"agent_id"'*) ;;
    *) exit 0 ;;
  esac
fi
# 配置统一走 nexusops-plugins env（YAML 由 CLI 解析，bash 不解析 YAML）；CLI 缺失静默跳过。
rules_bin="${NEXUSOPS_RULES_BIN:-}"
[ -n "$rules_bin" ] || rules_bin="$(command -v nexusops-plugins 2>/dev/null || true)"
if [ -n "$rules_bin" ]; then
  # set -a：env 输出是 KEY='value' 赋值（无 export），不自动导出的话 Node 引擎读不到配置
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
if [ "$mode" = "subguard" ]; then
  exec "$node_bin" "${dir}/guardian.mjs" "$mode" <<<"$subguard_payload"
fi
exec "$node_bin" "${dir}/guardian.mjs" "$mode"
