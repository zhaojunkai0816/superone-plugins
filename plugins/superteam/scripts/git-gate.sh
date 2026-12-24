#!/usr/bin/env bash
# git-gate.sh —— 项目 git 门禁装配器（project 插件分发，幂等可重跑）。
#
# 做什么：
#   1. 装 pre-push 同步检查 hook（源 = 本脚本同目录 pre-push；已有不同版本不覆盖，提示人工合并）。
#   2. 项目级 git config 三件套：pull.ff / rebase.autoStash / fetch.prune（已有值不动）。
# hooks 落点：已设 core.hooksPath 用它；.git/hooks 已有自定义 hook 就地装（不切走旧 hook）；否则设 core.hooksPath .githooks。
# 用法： bash git-gate.sh <项目根>
# 退出码： 0 装好或幂等跳过；1 装配失败；2 用法错误。
set -uo pipefail

[ -n "${1:-}" ] || { echo "用法: bash git-gate.sh <项目根>" >&2; exit 2; }
root="$1"

dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd)" || exit 1
src="$dir/pre-push"
[ -f "$src" ] ||
  { echo "[FAIL] 装配失败:找不到 pre-push 源文件($src)——插件不完整,重装 superteam 插件后重跑" >&2; exit 1; }

git -C "$root" rev-parse --is-inside-work-tree >/dev/null 2>&1 ||
  { echo "[FAIL] 装配失败:$root 不是 git 仓库——先 git init 或确认项目根后重跑" >&2; exit 1; }

# 落点判定
hooks_path="$(git -C "$root" config --get core.hooksPath || true)"
hooks_path="${hooks_path//\\//}"
if [ -n "$hooks_path" ]; then
  case "$hooks_path" in
    /* | [A-Za-z]:*) hooks_dir="$hooks_path" ;;
    *) hooks_dir="$root/$hooks_path" ;;
  esac
elif [ -d "$root/.git/hooks" ] &&
  [ -n "$(ls "$root/.git/hooks" 2>/dev/null | grep -v '\.sample$' || true)" ]; then
  hooks_dir="$root/.git/hooks"
  echo ".git/hooks 已有自定义 hook,不切换 core.hooksPath,pre-push 就地装入"
else
  if git -C "$root" config core.hooksPath .githooks; then
    hooks_dir="$root/.githooks"
    echo "[PASS] 已设 core.hooksPath=.githooks"
  else
    echo "[FAIL] 装配失败:写入 git config core.hooksPath 失败——检查项目根的 git 权限" >&2
    exit 1
  fi
fi

mkdir -p "$hooks_dir" 2>/dev/null ||
  { echo "[FAIL] 装配失败:无法创建 hooks 目录($hooks_dir)——检查目录权限" >&2; exit 1; }

# 一、装 pre-push：缺则装；与源逐字相同跳过；不同不覆盖（防吞项目自定义 hook）
if [ -f "$hooks_dir/pre-push" ]; then
  if cmp -s "$src" "$hooks_dir/pre-push"; then
    echo "[PASS] pre-push 同步检查已就位,跳过"
  else
    echo "[WARN] 已有自定义 pre-push($hooks_dir/pre-push),未覆盖——需要同步检查时人工比对合并,逻辑参考插件内 scripts/pre-push" >&2
  fi
else
  cp "$src" "$hooks_dir/pre-push" ||
    { echo "[FAIL] 装配失败:无法写入 $hooks_dir/pre-push——检查目录权限" >&2; exit 1; }
  chmod +x "$hooks_dir/pre-push" 2>/dev/null || true
  echo "[PASS] 已装 pre-push 同步检查:push 前远端有新提交会拦截并提示先拉取"
fi

# 二、config 三件套：缺才设，已有值尊重不动
for kv in pull.ff=only rebase.autoStash=true fetch.prune=true; do
  key="${kv%%=*}"
  cur="$(git -C "$root" config --get "$key" || true)"
  if [ -n "$cur" ]; then
    echo "$key 已配置($cur),未改动"
  elif git -C "$root" config "$key" "${kv#*=}"; then
    echo "[PASS] 已设 $key=${kv#*=}(项目级)"
  else
    echo "[WARN] $key 写入失败,跳过——push 前同步检查仍生效,此项建议手动补" >&2
  fi
done

exit 0
