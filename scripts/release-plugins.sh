#!/usr/bin/env bash
# release-plugins.sh —— 内容改动 + plugin.json / marketplace.json 版本打进同一个提交
# 用法：bash scripts/release-plugins.sh [--dry-run] --patch|--minor|--major <插件...> --message "<信息>"
# 前置：内容改动已 git add；收录插件（有 upstream.json）不手工发版。
# 退出码：0 成功；1 参数/前置/校验失败。
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

usage() {
  sed -n '2,5p' "$0" | sed 's/^# \{0,1\}//'
}

die() { echo "错误：$*" >&2; exit 1; }

bump_type=""
dry_run=0
message=""
declare -a plugins=()

while [ $# -gt 0 ]; do
  case "$1" in
    --major|--minor|--patch)
      [ -z "$bump_type" ] || die "只能指定一个 bump 级别"
      bump_type="${1#--}"
      shift
      ;;
    --dry-run) dry_run=1; shift ;;
    --message)
      [ $# -ge 2 ] || die "--message 缺少内容"
      message="$2"
      shift 2
      ;;
    -h|--help) usage; exit 0 ;;
    --*) die "未知参数：$1" ;;
    *)
      plugins+=("$1")
      shift
      ;;
  esac
done

[ -n "$bump_type" ] || die "缺少 bump 级别（--patch / --minor / --major）"
[ -n "$message" ] || die "缺少 --message 提交信息"
[ "${#plugins[@]}" -gt 0 ] || die "缺少插件名"
command -v jq >/dev/null 2>&1 || die "缺少 jq，先安装（brew install jq）"

marketplace=".claude-plugin/marketplace.json"
[ -f "$marketplace" ] || die "找不到 $marketplace"

declare -a manifest_paths=()
declare -a plans=()
declare -a new_versions=()

for p in "${plugins[@]}"; do
  [ ! -f "external_plugins/$p/upstream.json" ] || die "$p 是收录插件（external_plugins/），版本跟上游，不手工发版"
  pj="plugins/$p/.claude-plugin/plugin.json"
  [ -f "$pj" ] || die "插件不存在或缺少 plugin.json：$p"

  old_v=$(jq -r '.version' "$pj")
  mp_v=$(jq -r --arg n "$p" '.plugins[] | select(.name == $n) | .version' "$marketplace")
  [ -n "$mp_v" ] && [ "$mp_v" != "null" ] || die "marketplace.json 找不到插件 $p"
  [ "$old_v" = "$mp_v" ] || die "$p 的 plugin.json($old_v) 与 marketplace.json($mp_v) 版本不一致"

  IFS=. read -r major minor patch <<< "$old_v"
  case "$bump_type" in
    major) major=$((major + 1)); minor=0; patch=0 ;;
    minor) minor=$((minor + 1)); patch=0 ;;
    patch) patch=$((patch + 1)) ;;
  esac
  new_v="$major.$minor.$patch"

  plans+=("$p $old_v -> $new_v")
  new_versions+=("$new_v")
  manifest_paths+=("$pj")
done

echo "发版计划（${bump_type}）："
printf '  %s\n' "${plans[@]}"
if [ "$dry_run" = 1 ]; then
  echo "dry-run：未改动任何文件"
  exit 0
fi

# 清单必须干净，失败回滚时才不会误伤用户改动
if ! git diff --quiet -- "$marketplace" "${manifest_paths[@]}" ||
  ! git diff --cached --quiet -- "$marketplace" "${manifest_paths[@]}"; then
  die "插件清单有未提交改动，先处理再发版"
fi

# 内容改动必须已暂存：release-plugins.sh 把内容与版本打进同一个提交
if git diff --cached --quiet; then
  die "没有已暂存的内容改动。先 git add <内容改动>，再跑本脚本"
fi

restore_manifests() {
  git checkout HEAD -- "$marketplace" "${manifest_paths[@]}" 2>/dev/null || true
}

# 写版本号
for idx in "${!plugins[@]}"; do
  p="${plugins[$idx]}"
  pj="${manifest_paths[$idx]}"
  new_v="${new_versions[$idx]}"
  tmp=$(mktemp)
  jq --indent 2 --arg v "$new_v" '.version = $v' "$pj" > "$tmp" && mv "$tmp" "$pj"
  tmp=$(mktemp)
  jq --indent 2 --arg n "$p" --arg v "$new_v" \
    '(.plugins[] | select(.name == $n) | .version) = $v' "$marketplace" > "$tmp" && mv "$tmp" "$marketplace"
done

if ! python3 scripts/check-manifests.py >/dev/null 2>&1; then
  restore_manifests
  die "清单校验失败，已回滚版本号"
fi

git add "$marketplace" "${manifest_paths[@]}"

# 内容 + 清单一次提交
if ! git commit -F - <<< "$message"; then
  restore_manifests
  die "提交失败（多半是 pre-commit 门），清单已回滚；修好后重跑"
fi

echo
echo "发版完成：$(git log -1 --format='%h %s')"
echo "推送：git push origin dev（master 合并由用户处理）"
