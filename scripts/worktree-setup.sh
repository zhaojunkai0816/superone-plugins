#!/usr/bin/env bash
# worktree-setup.sh —— 把 node_modules / project.local.yaml / .claude/logs 从主检出 symlink 到当前 worktree（幂等）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

usage() {
  cat <<'EOF'
用法: bash scripts/worktree-setup.sh

在隔离 worktree 内运行，把 node_modules、project.local.yaml 与 .claude/logs 以 symlink 指回主检出。
幂等；主检出内运行直接返回。退出码: 0 已就绪；1 失败；2 用法错误。
EOF
}

case "${1:-}" in
  -h | --help)
    usage
    exit 0
    ;;
  '') ;;
  *)
    echo "[FAIL] 未知参数：$1" >&2
    usage >&2
    exit 2
    ;;
esac

abs() {
  case "$1" in
    /*) printf '%s\n' "$1" ;;
    *) printf '%s\n' "$ROOT/$1" ;;
  esac
}

git_dir="$(git -C "$ROOT" rev-parse --git-dir)"
common_dir="$(git -C "$ROOT" rev-parse --git-common-dir)"
if [ "$(abs "$git_dir")" = "$(abs "$common_dir")" ]; then
  echo "当前是主检出，无需 setup"
  exit 0
fi

main_root=""
while IFS= read -r line; do
  case "$line" in
    worktree\ *)
      main_root="${line#worktree }"
      break
      ;;
  esac
done < <(git -C "$ROOT" worktree list --porcelain)

if [ -z "$main_root" ] || [ ! -d "$main_root" ]; then
  echo "[FAIL] 找不到主工作区" >&2
  exit 1
fi

link_from_main() {
  src="$1"
  dst="$2"
  name="$3"
  if [ -e "$dst" ] || [ -L "$dst" ]; then
    echo "[PASS] ${name} 已存在，跳过"
    return 0
  fi
  if [ ! -e "$src" ]; then
    echo "[WARN] 主检出没有 ${name}，跳过"
    return 0
  fi
  if ln -s "$src" "$dst" 2>/dev/null; then
    echo "[PASS] ${name} → ${src}"
    return 0
  fi
  echo "[FAIL] ${name} symlink 失败（Windows 需开发者模式）；请手动 npm install 或复制 project.local.yaml" >&2
  return 1
}

fail=0
link_from_main "$main_root/node_modules" "$ROOT/node_modules" "node_modules" || fail=1
link_from_main "$main_root/project.local.yaml" "$ROOT/project.local.yaml" "project.local.yaml" || fail=1
link_from_main "$main_root/.claude/logs" "$ROOT/.claude/logs" ".claude/logs" || fail=1
exit "$fail"