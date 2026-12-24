#!/usr/bin/env bash
# obs-distill.sh —— 观测模式提炼入口（Stop 触发，节流在 shell + CLI 双侧）。
#
# Stop 每轮都触发：先看全局状态文件 mtime（1h 内直接退出，连 Node 都不起）；命中后交给
# nexusops-observability distill。CLI 缺失 / 任何失败静默 exit 0（失败静默红线）。
set -uo pipefail

obs_flag="${CLAUDE_PLUGIN_OPTION_AINMM_OBS_ENABLED:-${AINMM_OBS_ENABLED:-}}"
case "$obs_flag" in
  false|FALSE|False|0) exit 0 ;;
esac

obs_dir="${NEXUSOPS_OBSERVABILITY_HOME:-$HOME/.nexusops/observation}"
obs_state="$obs_dir/.distill-state"
if [ -n "${HOME:-}" ] && [ -f "$obs_state" ] &&
  [ -n "$(find "$obs_state" -mmin -60 -print -quit 2>/dev/null)" ]; then
  exit 0
fi

bin="${NEXUSOPS_OBSERVABILITY_BIN:-}"
if [ -z "$bin" ]; then
  bin="$(command -v nexusops-observability 2>/dev/null || true)"
fi
[ -n "$bin" ] || exit 0

"$bin" distill "$@" >/dev/null 2>&1 || true
exit 0