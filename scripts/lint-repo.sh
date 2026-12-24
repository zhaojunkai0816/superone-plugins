#!/usr/bin/env bash
# lint-repo.sh —— 本仓 lint 硬门：eslint + prettier + ruff + md 语法校验
# 用法：bash scripts/lint-repo.sh [--staged]（--staged 只查暂存 .mjs，给 pre-commit 用）
set -uo pipefail

die() {
  echo "[FAIL] $*" >&2
  exit 1
}

root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"

# 默认全量；--staged 只取暂存区 .mjs（不扫存量）
eslint_bin="$root/node_modules/.bin/eslint"
if [ ! -x "$eslint_bin" ]; then
  eslint_bin="$(command -v eslint || true)"
fi
[ -n "$eslint_bin" ] ||
  die "eslint 未安装——先在仓库根 npm install（devDeps 见 package.json），或跑 scripts/setup-repo.sh"

prettier_bin="$root/node_modules/.bin/prettier"
if [ ! -x "$prettier_bin" ]; then
  prettier_bin="$(command -v prettier || true)"
fi
[ -n "$prettier_bin" ] ||
  die "prettier 未安装——先在仓库根 npm install（devDeps 见 package.json），或跑 scripts/setup-repo.sh"

mjs_targets=()
if [ "${1:-}" = "--staged" ]; then
  while IFS= read -r file; do
    case "$file" in
      plugins/*.mjs) mjs_targets+=("$file") ;;
    esac
  done < <(cd "$root" && git diff --cached --name-only --diff-filter=ACMR)
  [ ${#mjs_targets[@]} -gt 0 ] || echo "本次提交无 .mjs 改动，跳过 eslint / prettier"
else
  mjs_targets=("plugins/**/*.mjs")
fi

if [ ${#mjs_targets[@]} -gt 0 ]; then
  (cd "$root" && "$eslint_bin" "${mjs_targets[@]}") || exit 1
  # 格式差异按提示跑 npm run format
  (cd "$root" && "$prettier_bin" --check "${mjs_targets[@]}") || exit 1
fi

# hook 进程 PATH 常缺 ~/.local/bin，uv 的默认安装位也要兜底
RUFF_PIN="0.17.5"
if command -v uvx >/dev/null 2>&1; then
  ruff_cmd=(uvx "ruff@${RUFF_PIN}")
elif command -v ruff >/dev/null 2>&1; then
  ruff_cmd=(ruff)
elif [ -x "$HOME/.local/bin/uvx" ]; then
  ruff_cmd=("$HOME/.local/bin/uvx" "ruff@${RUFF_PIN}")
elif [ -x "$HOME/.cargo/bin/uvx" ]; then
  ruff_cmd=("$HOME/.cargo/bin/uvx" "ruff@${RUFF_PIN}")
else
  die "ruff 不可用——安装 uv（https://docs.astral.sh/uv/）后 uvx 自动拉 ruff@${RUFF_PIN}"
fi
(cd "$root" && "${ruff_cmd[@]}" check . && "${ruff_cmd[@]}" format --check .) || exit 1

# gitignore 的根文件与未落盘的 docs 目录在 worktree 里不存在，只检查在场路径
rules_bin="${NEXUSOPS_RULES_BIN:-}"
[ -n "$rules_bin" ] || rules_bin="$(command -v nexusops-plugins 2>/dev/null || true)"
[ -n "$rules_bin" ] ||
  die "nexusops-plugins 不可用——先装团队 CLI（≥ 0.2.0，含 md 命令）"
"$rules_bin" md --help >/dev/null 2>&1 ||
  die "nexusops-plugins 版本过旧——需 ≥ 0.2.0（含 md 命令），升级团队 CLI"
md_targets="plugins README.md"
[ -d docs ] && md_targets="docs $md_targets"
[ -f AGENTS.md ] && md_targets="$md_targets AGENTS.md"
[ -f MEMORY.md ] && md_targets="$md_targets MEMORY.md"
# 成功只留汇总，不回放逐文件 [PASS]；新版 CLI 有 --quiet，旧版没有则本地过滤
md_quiet=""
"$rules_bin" md --help 2>/dev/null | grep -q -- '--quiet' && md_quiet="--quiet"
md_log="$(mktemp)"
# shellcheck disable=SC2086
if (cd "$root" && "$rules_bin" md --check $md_targets --exclude docs/references $md_quiet) >"$md_log" 2>&1; then
  grep -v -E '^\[PASS\] .*\.md$' "$md_log" || true
  rm -f "$md_log"
else
  cat "$md_log" >&2
  rm -f "$md_log"
  exit 1
fi