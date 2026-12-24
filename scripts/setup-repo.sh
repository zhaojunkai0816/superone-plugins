#!/usr/bin/env bash
# setup-repo.sh —— 新 clone / 新机器初始化：检查依赖 + npm install + 挂 .githooks（只检查不改动用 --check）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

usage() {
  cat <<'EOF'
用法: bash scripts/setup-repo.sh [--check]

  --check   只体检，不 npm install、不改 git 配置
  -h        看用法

退出码: 0 就绪；1 缺关键依赖；2 用法错误。
EOF
}

check_only=0
case "${1:-}" in
  "") ;;
  --check) check_only=1 ;;
  -h | --help)
    usage
    exit 0
    ;;
  *)
    echo "未知参数：$1" >&2
    usage >&2
    exit 2
    ;;
esac

fail=0
warn=0

ok() { echo "[PASS] $*"; }
missing() {
  echo "[FAIL] $*" >&2
  fail=1
}
optional_missing() {
  echo "[WARN] $*" >&2
  warn=1
}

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

echo "环境体检：$ROOT"

# git
if command -v git >/dev/null 2>&1; then
  ok "git $(git --version | awk '{print $3}')"
else
  missing "git 不可用——先安装 git"
fi

# node >= 24
if command -v node >/dev/null 2>&1; then
  node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  if [ "$node_major" -ge 24 ]; then
    ok "node $(node --version)"
  else
    missing "node 版本过旧（当前 $(node --version)，需要 ≥ 24）——用 nvm / fnm 升级"
  fi
else
  missing "node 不可用——安装 Node.js ≥ 24（nvm / fnm / 官网）"
fi

# npm
if command -v npm >/dev/null 2>&1; then
  ok "npm $(npm --version)"
else
  missing "npm 不可用——随 Node.js 安装"
fi

# python >= 3.11 + PyYAML
if py="$(find_python)"; then
  py_tag="$("$py" -c 'import sys; print(sys.version_info[0] * 100 + sys.version_info[1])' 2>/dev/null || echo 0)"
  if [ "$py_tag" -ge 311 ]; then
    ok "$py $("$py" --version 2>&1)"
  else
    missing "python 版本过旧（$("$py" --version 2>&1)，需要 ≥ 3.11）"
  fi
  if "$py" -c 'import yaml' >/dev/null 2>&1; then
    ok "PyYAML 可用"
  else
    missing "PyYAML 缺失——$py -m pip install pyyaml（构建/CRG 校验需要）"
  fi
else
  missing "python 不可用——安装 Python 3.11+（python3 / python / py 任一可用）"
fi

# jq
if command -v jq >/dev/null 2>&1; then
  ok "jq $(jq --version)"
else
  missing "jq 不可用——brew install jq（release-plugins.sh 改写 JSON 需要）"
fi

# nexusops-plugins
rules_bin="${NEXUSOPS_RULES_BIN:-nexusops-plugins}"
if command -v "$rules_bin" >/dev/null 2>&1 || [ -x "$rules_bin" ]; then
  ok "nexusops-plugins 可用"
else
  missing "nexusops-plugins 不可用——安装团队 CLI nexusops-plugins（或设 NEXUSOPS_RULES_BIN）"
fi

# nexusops-host
host_bin="${NEXUSOPS_HOST_BIN:-nexusops-host}"
if command -v "$host_bin" >/dev/null 2>&1 || [ -x "$host_bin" ]; then
  ok "nexusops-host 可用"
else
  missing "nexusops-host 不可用——安装团队 CLI nexusops-host（或设 NEXUSOPS_HOST_BIN）"
fi

# nexusops-insight
if command -v nexusops-insight >/dev/null 2>&1; then
  ok "nexusops-insight 可用"
else
  missing "nexusops-insight 不可用——安装团队 CLI nexusops-insight"
fi

# uv 或 ruff（self-lint 二选一）
if command -v uvx >/dev/null 2>&1 || command -v ruff >/dev/null 2>&1; then
  ok "ruff 运行链可用（uvx / ruff）"
else
  missing "uv 与 ruff 都不可用——安装 uv（https://docs.astral.sh/uv/）或 ruff"
fi

# 可选：claude / code-review-graph / docker
if command -v claude >/dev/null 2>&1; then
  ok "claude CLI 可用"
else
  optional_missing "claude CLI 不可用——官方插件校验需要；没有时跑 bash scripts/check-repo.sh --skip-official"
fi
if command -v code-review-graph >/dev/null 2>&1 || command -v uvx >/dev/null 2>&1; then
  ok "code-review-graph 运行链可用（CLI / uvx）"
else
  optional_missing "code-review-graph 不可用——需要图谱时 uv tool install code-review-graph"
fi
if command -v docker >/dev/null 2>&1; then
  ok "docker 可用"
else
  optional_missing "docker 不可用——devops / compose 相关任务需要"
fi

if [ "$check_only" -eq 0 ]; then
  echo
  if command -v npm >/dev/null 2>&1; then
    echo "== npm install"
    if npm install --no-audit --no-fund; then
      ok "npm devDeps 已安装"
    else
      missing "npm install 失败——按输出修复后重跑"
    fi
  fi

  if command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo
    echo "== git config core.hooksPath .githooks"
    if git config core.hooksPath .githooks; then
      if [ "$(git config --get core.hooksPath)" = ".githooks" ]; then
        ok "git hooks 已挂到 .githooks"
      else
        missing "git hooks 挂载未生效——检查 git config core.hooksPath"
      fi
    else
      missing "git config core.hooksPath 失败——确认在 git 仓库内"
    fi

    echo
    echo "== git 同步配置（pull.rebase / rebase.autoStash / fetch.prune，已有值不动）"
    for kv in pull.rebase=true rebase.autoStash=true fetch.prune=true; do
      key="${kv%%=*}"
      if [ -n "$(git config --get "$key" 2>/dev/null || true)" ]; then
        ok "$key 已配置，未改动"
      elif git config "$key" "${kv#*=}"; then
        ok "$key=${kv#*=}（项目级）"
      else
        missing "$key 写入失败——手动补：git config $key ${kv#*=}"
      fi
    done
    ok "pre-push 同步检查已随 .githooks 挂载生效（push 前远端有新提交会拦截提示）"
  fi
fi

echo
if [ "$fail" -ne 0 ]; then
  echo "[FAIL] 环境未就绪——按上面缺项安装后重跑 bash scripts/setup-repo.sh" >&2
  exit 1
fi
if [ "$warn" -ne 0 ]; then
  echo "[PASS] 关键依赖就绪（有可选依赖未装）"
else
  echo "[PASS] 环境就绪"
fi
echo "下一步：bash scripts/check-repo.sh（提交/推送前总检）"
