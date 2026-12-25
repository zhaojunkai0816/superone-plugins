#!/usr/bin/env bash
# 提交署名 + 会话 id 注入（commit-msg 钩子薄入口）。
# 署名（插件仓 ADR-20261121）：多数宿主会自行注入 Co-Authored-By；消息里没有署名时，
# 本钩子按 project.yaml 的 tool_signature_map 兜底机写；signature-unknown-identity（WARN）
# 对未知 Co-Authored-By 身份提醒确认，不阻断。
# 溯源：项目 project.yaml 的 rules.provenance.enabled: true 时，追加一行
# Provenance-Session；署名与会话键都由与本脚本同目录的 provenance.mjs 处理（安装器随
# 门禁脚本一并落 scripts/；定位不到时静默跳过）；失败静默不阻塞提交。
# 规则实现（身份清单唯一维护点）在 nexusops-plugins CLI。
# 本脚本只是 commit-msg 钩子的薄入口：CLI 缺失时如实提示并放行（不因工具缺失卡住提交）。
#
# 接入方式：
#   前端（husky 管理）：.husky/commit-msg 加 `bash scripts/check-ai-signature.sh "$1"`
#   无 npm 仓库：.git/hooks/commit-msg 追加一行 `bash scripts/check-ai-signature.sh "$1"`
# 溯源台账（可选）：post-commit 钩子加 `bash scripts/check-ai-signature.sh --post-commit`
#   ——追加一行提交指纹进 .claude/logs/provenance/commits.jsonl（observe 级观测，失败静默）。
#
# 用法: check-ai-signature.sh <commit-msg 文件> | --post-commit
set -uo pipefail
bin="${NEXUSOPS_RULES_BIN:-nexusops-plugins}"

# 定位 provenance.mjs：优先与脚本同目录（安装器落 scripts/），回退插件根
# （插件根变量仅插件 hook 进程注入；git hook / Bash 里一般取不到）；node 不可用返回非零。
script_dir="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || script_dir=""
provenance_script() {
  command -v node >/dev/null 2>&1 || return 1
  for cand in "${script_dir}/provenance.mjs" "${CLAUDE_PLUGIN_ROOT:-}/assets/scripts/provenance.mjs"; do
    if [ -n "$cand" ] && [ -f "$cand" ]; then
      printf '%s' "$cand"
      return 0
    fi
  done
  return 1
}

if [ "${1:-}" = "--post-commit" ]; then
  prov="$(provenance_script)" || exit 0
  detect="$(node "$prov" detect 2>/dev/null)" || exit 0
  [ -n "$detect" ] || exit 0
  python_bin=""
  for candidate in python3 python py; do
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" --version >/dev/null 2>&1; then
      python_bin="$candidate"
      break
    fi
  done
  [ -n "$python_bin" ] || exit 0
  NEXUSOPS_PROVENANCE_DETECT="$detect" "$python_bin" - << 'PYEOF' || exit 0
import json
import os
import subprocess
import sys
from pathlib import Path

detect = os.environ.get("NEXUSOPS_PROVENANCE_DETECT", "")
fields = dict(item.split("=", 1) for item in detect.split() if "=" in item)

def run(args: list[str]) -> str:
    return subprocess.run(args, capture_output=True, text=True).stdout.strip()

top = run(["git", "rev-parse", "--show-toplevel"])
if not top:
    sys.exit(0)

log_root = os.environ.get("GUARDIAN_LOG_DIR") or str(Path(top) / ".claude" / "logs")
target = Path(log_root) / "provenance" / "commits.jsonl"
target.parent.mkdir(parents=True, exist_ok=True)
row = {
    "schema_version": 1,
    "commit_hash": run(["git", "log", "-1", "--format=%H"]),
    "commit_time": run(["git", "log", "-1", "--format=%cI"]),
    "repository": Path(top).name,
    "branch": run(["git", "rev-parse", "--abbrev-ref", "HEAD"]),
    "author": run(["git", "log", "-1", "--format=%an"]),
    "tool": fields.get("tool", "human"),
    "session_id": fields.get("session_id"),
}
with target.open("a", encoding="utf-8") as handle:
    handle.write(json.dumps(row, ensure_ascii=False) + "\n")
PYEOF
  exit 0
fi

msg_file="${1:?用法: check-ai-signature.sh <commit-msg 文件> | --post-commit}"
if ! command -v "$bin" >/dev/null 2>&1; then
  echo "[WARN] nexusops-plugins CLI 不可用，提交检查已跳过（安装团队 CLI 后重试，或设 NEXUSOPS_RULES_BIN）" >&2
  exit 0
fi
"$bin" commit --message-file "$msg_file" || exit 1
prov="$(provenance_script)" && node "$prov" append --message-file "$msg_file" >/dev/null 2>&1 || true
exit 0
