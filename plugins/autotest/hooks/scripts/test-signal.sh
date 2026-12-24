#!/usr/bin/env bash
# test-signal.sh —— 测试结果摘要入口（PostToolUse Bash/PowerShell）。
#
# 先按 stdin JSON 的命令做廉价预检，非测试命令直接退出，不启动 Node；
# 命中后把 stdin 原样交给 `nexusops-host signal`（输出解析、观测日志、摘要注入都在 CLI）。
# 缺依赖 / 任何失败静默 exit 0（失败静默红线）。
set -uo pipefail

payload="$(cat)"
printf '%s' "$payload" |
  grep -Eq '"command"[[:space:]]*:[[:space:]]*"(pytest|python3?|py|npm|pnpm|yarn|npx|vitest)([[:space:]]|")' ||
  exit 0

# 解析 nexusops-host（Windows 兼容：node.exe / .cmd 由 npm 生成的 shim 探测）
bin="${NEXUSOPS_HOST_BIN:-}"
[ -n "$bin" ] || bin="$(command -v nexusops-host 2>/dev/null || true)"
[ -n "$bin" ] || exit 0
for cand in "$bin" "${bin}.cmd"; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" --version >/dev/null 2>&1; then
    printf '%s' "$payload" | "$cand" signal --source autotest || true
    exit 0
  fi
done
exit 0