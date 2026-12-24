#!/usr/bin/env bash
# check-repo.sh —— push / 发版前总检：清单 + docs + 测试 + 脚本语法 + 官方校验 + 组件机检
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

usage() {
  cat <<'EOF'
用法: bash scripts/check-repo.sh [--all | --changed] [--base <ref>] [--strict] [--skip-official]

  --all             校验全部自研插件（默认）
  --changed         只校验 git 变更涉及的插件（基线默认 origin/master → master）
  --base <ref>      --changed 的比较基线
  --strict          官方校验带 --strict（警告也失败）
  --skip-official   跳过 claude plugin validate / test
  agent-check / command-check：--changed 只门变更插件的 agents 与 commands 目录，全量口径全仓扫
  -h, --help        看用法

退出码: 0 全绿；1 任一失败；2 用法错误。
EOF
}

scope="all"
base=""
strict=0
skip_official=0

while [ $# -gt 0 ]; do
  case "$1" in
    --all) scope="all"; shift ;;
    --changed) scope="changed"; shift ;;
    --base)
      [ $# -ge 2 ] || { echo "错误：--base 缺少 ref" >&2; exit 2; }
      base="$2"
      shift 2
      ;;
    --strict) strict=1; shift ;;
    --skip-official) skip_official=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *)
      echo "未知参数：$1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

find_python() {
  local cand
  for cand in python3 python py; do
    if command -v "$cand" >/dev/null 2>&1 && "$cand" --version >/dev/null 2>&1; then
      printf '%s\n' "$cand"
      return 0
    fi
  done
  return 1
}

fail=0
run() {
  echo
  echo "== $*"
  if "$@"; then
    echo "[PASS] 通过"
  else
    echo "[FAIL] 失败：$*" >&2
    fail=1
  fi
}

collect_scripts() {
  local f name
  while IFS= read -r f; do
    [ -f "$f" ] || continue
    case "$f" in
      plugins/*/*)
        name="${f#plugins/}"
        name="${name%%/*}"
        [ -f "plugins/$name/upstream.json" ] && continue
        ;;
    esac
    printf '%s\n' "$f"
  done < <(git ls-files 'scripts/*.sh' '.githooks/*' 'plugins/*/hooks/scripts/*.sh' 'plugins/*/scripts/*.sh' | sort -u)
}

check_script_syntax() {
  local f bad=0
  local files=()
  while IFS= read -r f; do files+=("$f"); done < <(collect_scripts)
  [ "${#files[@]}" -gt 0 ] || {
    echo "没有可检查的 shell 脚本"
    return 0
  }
  for f in "${files[@]}"; do
    if ! bash -n "$f"; then
      echo "[FAIL] 语法错误：$f" >&2
      bad=1
    fi
  done
  echo "已检查 ${#files[@]} 个 shell 脚本语法"
  return "$bad"
}

check_script_portability() {
  local f bad=0 checked=0
  local files=()
  local pattern='readlink[[:space:]]+-f|realpath[[:space:]]|stat[[:space:]]+-c|date[[:space:]]+-d|grep[[:space:]]+-P|xargs[[:space:]]+-r|mapfile|readarray|declare[[:space:]]+-A|\$\{[A-Za-z_][A-Za-z0-9_]*(,,|\^\^)\}'
  while IFS= read -r f; do files+=("$f"); done < <(collect_scripts)
  [ "${#files[@]}" -gt 0 ] || {
    echo "没有可检查的 shell 脚本"
    return 0
  }
  for f in "${files[@]}"; do
    # 本脚本正文包含检测模式自身，跳过自检避免误报。
    [ "$f" = "scripts/check-repo.sh" ] && continue
    checked=$((checked + 1))
    if grep -q $'\r' "$f"; then
      echo "[FAIL] CRLF：$f" >&2
      bad=1
    fi
    if grep -nE "$pattern" "$f"; then
      echo "[FAIL] 非跨平台写法：$f" >&2
      bad=1
    fi
  done
  echo "已检查 ${checked} 个 shell 脚本跨平台模式"
  return "$bad"
}

list_self_developed() {
  local dir name
  for dir in plugins/*/; do
    name="$(basename "$dir")"
    [ -f "$dir/upstream.json" ] && continue
    printf '%s\n' "$name"
  done
}

resolve_base() {
  if [ -n "$base" ]; then
    printf '%s\n' "$base"
    return 0
  fi
  local cand
  for cand in origin/master master; do
    if git rev-parse --verify --quiet "$cand" >/dev/null; then
      printf '%s\n' "$cand"
      return 0
    fi
  done
  return 1
}

list_changed() {
  local base_ref changed_files
  if ! base_ref="$(resolve_base)"; then
    echo "[WARN] 找不到比较基线（origin/master / master），改为全量校验" >&2
    list_self_developed
    return
  fi

  changed_files="$(
    {
      git diff --name-only "$base_ref"...HEAD 2>/dev/null || true
      git diff --name-only 2>/dev/null || true
      git diff --cached --name-only 2>/dev/null || true
      git ls-files --others --exclude-standard 2>/dev/null || true
    } | sort -u
  )"

  if printf '%s\n' "$changed_files" | grep -qx '.claude-plugin/marketplace.json'; then
    echo "[WARN] marketplace.json 有变更，改为全量校验" >&2
    list_self_developed
    return
  fi

  printf '%s\n' "$changed_files" |
    awk -F/ '$1 == "plugins" && NF > 1 { print $2 }' |
    sort -u |
    while IFS= read -r name; do
      [ -n "$name" ] || continue
      [ -f "plugins/$name/upstream.json" ] && continue
      printf '%s\n' "$name"
    done
}

validate_one() {
  local name="$1"
  local -a args=(plugin validate "plugins/$name")
  if [ "$strict" -eq 1 ]; then
    args+=(--strict)
  fi

  echo
  echo "== claude ${args[*]}"
  if ! claude "${args[@]}"; then
    echo "[FAIL] 校验失败：$name" >&2
    fail=1
  fi

  if grep -q '"modules"' "plugins/$name/hooks/hooks.json" 2>/dev/null; then
    echo "== claude plugin test plugins/$name"
    if ! claude plugin test "plugins/$name"; then
      echo "[FAIL] mod 测试失败：$name" >&2
      fail=1
    fi
  fi
}

check_official() {
  if [ "$skip_official" -eq 1 ]; then
    echo
    echo "↷ 已按 --skip-official 跳过官方插件校验"
    return
  fi
  if ! command -v claude >/dev/null 2>&1; then
    echo "[FAIL] claude CLI 不可用——装 Claude Code 后重跑，或加 --skip-official 跳过官方校验" >&2
    fail=1
    return
  fi

  local -a plugins=()
  local name
  if [ "$scope" = "changed" ]; then
    while IFS= read -r name; do
      # master..HEAD 的删除提交会留下已不存在的插件路径，跳过（无目录无从校验）
      [ -n "$name" ] && [ -d "plugins/$name" ] && plugins+=("$name")
    done < <(list_changed)
  else
    while IFS= read -r name; do
      plugins+=("$name")
    done < <(list_self_developed)
  fi

  if [ "${#plugins[@]}" -eq 0 ]; then
    echo
    echo "没有需要官方校验的插件（--changed 范围为空）"
    return
  fi

  echo
  echo "官方校验范围（${#plugins[@]} 个自研插件）：${plugins[*]}"
  for name in "${plugins[@]}"; do
    validate_one "$name"
  done
}

echo "总检根：$ROOT"

py="$(find_python)" || {
  echo "[FAIL] python 不可用——先安装 Python 3.11+" >&2
  exit 1
}
run "$py" scripts/check-manifests.py
if [ ! -d docs ]; then
  echo
  echo "跳过 docs 规范检查：当前检出没有 docs/ 目录"
elif command -v nexusops-knowledge >/dev/null 2>&1; then
  run nexusops-knowledge docs check
elif [ -n "${NEXUSOPS_KNOWLEDGE_BIN:-}" ]; then
  run "$NEXUSOPS_KNOWLEDGE_BIN" docs check
else
  echo
  echo "== docs 规范检查"
  echo "[FAIL] 缺 nexusops-knowledge CLI（需 ≥ 0.1.0，含 docs 命令）——安装团队 CLI" >&2
  fail=1
fi
run bash scripts/test-repo.sh
run check_script_syntax
run check_script_portability
check_official

echo
if [ "$fail" -ne 0 ]; then
  echo "[FAIL] 总检未通过——先修失败项，再 push / 发版" >&2
  exit 1
fi
echo "[PASS] 总检全绿"
