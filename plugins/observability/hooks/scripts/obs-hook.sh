#!/usr/bin/env bash
# obs-hook.sh —— 观测 hook 薄启动器。
#
# 解析 `nexusops-observability`（NEXUSOPS_OBSERVABILITY_BIN 优先，其次 PATH），把 stdin 原样转交。
# CLI 缺失 / 任何失败静默 exit 0（失败静默红线，不阻塞会话）。
set -uo pipefail

# 观测总开关关闭时直接短路退出，避免每次工具调用拉起 CLI 子进程。
obs_flag="${CLAUDE_PLUGIN_OPTION_AINMM_OBS_ENABLED:-${AINMM_OBS_ENABLED:-}}"
case "$obs_flag" in
  false|FALSE|False|0) exit 0 ;;
esac

bin="${NEXUSOPS_OBSERVABILITY_BIN:-}"
if [ -z "$bin" ]; then
  bin="$(command -v nexusops-observability 2>/dev/null || true)"
fi
[ -n "$bin" ] || exit 0

"$bin" "$@" >/dev/null 2>&1 || true
exit 0