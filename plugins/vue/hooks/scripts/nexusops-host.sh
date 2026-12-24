#!/usr/bin/env bash
# nexusops-host.sh —— 宿主 hook 通用启动器。
#
# 只做四件事：解析 nexusops-host / node、读 stdin、按扩展名或 git 命令做廉价预检、exec 到 host 命令。
# 失败静默：缺依赖 / 缺命令一律 exit 0，不阻塞宿主（失败静默红线）。
#
# 用法（由 hooks.json 调用）：
#   nexusops-host.sh lint   <stack> <source> <exts> <profile> <mode>
#   nexusops-host.sh commit <profile> <only> <push:0|1> [source]
#   nexusops-host.sh doctor <stack> <profile> <label>
#   nexusops-host.sh doctor-bin <label> <detail>
#
# profile 相对本脚本目录解析（插件 hooks/profile*.json）。
set -uo pipefail

kind="${1:-}"
dir="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || exit 0
hooks_dir="$(cd "$dir/.." 2>/dev/null && pwd)" || exit 0

# 解析 nexusops-host 与 node（Windows 兼容：node.exe / .cmd）
bin="${NEXUSOPS_HOST_BIN:-}"
[ -n "$bin" ] || bin="$(command -v nexusops-host 2>/dev/null || true)"
node_ok=0
for cand in node node.exe; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" --version >/dev/null 2>&1; then
    node_ok=1
    break
  fi
done
cli_ok=0
if [ -n "$bin" ]; then
  for cli_cand in "$bin" "${bin}.cmd"; do
    if command -v "$cli_cand" >/dev/null 2>&1 && "$cli_cand" --version >/dev/null 2>&1; then
      cli_ok=1
      break
    fi
  done
fi

# 输出一次会话起点提示（仅 doctor / doctor-bin 缺依赖时）
emit_doctor() {
  local label="$1" detail="$2"
  local msg="${label} 代码检查未启用：当前会话找不到 nexusops-host 或 node，本次会话跳过${detail}。若已安装，重开终端或重启 IDE 让 PATH 生效后自动恢复；未安装则先装 nexusops-host（Node 24+，随团队 CLI 分发）。"
  local esc
  esc=${msg//\\/\\\\}
  esc=${esc//\"/\\\"}
  printf '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s"}}\n' "$esc"
}

if [ "$kind" = "doctor" ] || [ "$kind" = "doctor-bin" ]; then
  if [ "$cli_ok" = 0 ] || [ "$node_ok" = 0 ]; then
    if [ "$kind" = "doctor" ]; then
      emit_doctor "${4:-${2:-}}" "本栈规范检查"
    else
      emit_doctor "${2:-}" "${3:-提交检查}"
    fi
    exit 0
  fi
  [ "$kind" = "doctor-bin" ] && exit 0
  stack="${2:-}"
  profile="${3:-}"
  [ -n "$stack" ] && [ -n "$profile" ] || exit 0
  exec "$bin" doctor --stack "$stack" --profile "$hooks_dir/$profile"
fi

payload="$(cat)"

case "$kind" in
  lint)
    stack="${2:-}"
    source="${3:-}"
    exts="${4:-}"
    profile="${5:-}"
    mode="${6:-post}"
    [ -n "$stack" ] && [ -n "$profile" ] || exit 0
    pat=$(printf '%s' "$exts" | tr ',' '|')
    printf '%s' "$payload" | grep -Eq "\\.($pat)\"" || exit 0
    [ "$cli_ok" = 1 ] && [ "$node_ok" = 1 ] || exit 0
    printf '%s' "$payload" | exec "$bin" lint --stack "$stack" --source "$source" --profile "$hooks_dir/$profile" --mode "$mode"
    ;;
  commit)
    profile="${2:-}"
    only="${3:-}"
    push="${4:-0}"
    source="${5:-}"
    [ -n "$profile" ] || exit 0
    printf '%s' "$payload" | grep -Eq 'git[^"]*(commit|push)' || exit 0
    [ "$cli_ok" = 1 ] && [ "$node_ok" = 1 ] || exit 0
    set -- commit --profile "$hooks_dir/$profile" --only "$only"
    [ "$push" = "1" ] && set -- "$@" --push
    [ -n "$source" ] && set -- "$@" --source "$source"
    printf '%s' "$payload" | exec "$bin" "$@"
    ;;
  *)
    exit 0
    ;;
esac