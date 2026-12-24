#!/usr/bin/env bash
# dispatch-guard.sh —— 派工完整性守卫的薄启动器（PreToolUse）。
#
# 只做三件事：读 stdin、按敏捷角色预检、解析解释器；检测逻辑在 scripts/delivery_dispatch.py --hook。
# 失败静默：缺 python / 非目标事件 / 内部异常一律 exit 0，不阻塞 Agent 调用。
set -uo pipefail

dir="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || exit 0
payload="$(cat)"

printf '%s' "$payload" | grep -q 'superteam:' || exit 0

python_bin=""
for cand in python3 python py; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" --version >/dev/null 2>&1; then
    python_bin="$cand"
    break
  fi
done
[ -n "$python_bin" ] || exit 0

printf '%s' "$payload" | exec "$python_bin" "$dir/../../scripts/delivery_dispatch.py" --hook