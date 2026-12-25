#!/usr/bin/env bash
# 提交门禁薄入口（pre-commit）：规则实现在 nexusops-plugins CLI（`commit` 单一命令）。
# 缺省跑「凭据 security-credential-* + 提交纪律 commit-*」（扫暂存区）——敏感信息禁令的 staged-diff 面由 security-credential-* 兜底，
# 注释行一并命中；提交信息面由 commit-msg 的 check-ai-signature.sh（`commit --message-file`）覆盖。
# CLI 缺失时如实提示并放行（不因工具缺失卡住提交；安装团队 CLI 后重试）。
#
# docs 门：暂存区动了 docs/ 时跑 nexusops-knowledge docs check（知识库文档机检）。
# 必须修复项拦截提交，提醒放行；骨架与豁免语义由 CLI 读 project.yaml（nexusops.knowledge / nexusops.exemptions）。
# docs 根不存在时不跑（不拦整删 docs 的提交）；knowledge CLI 缺失静默放行；
# 可执行文件可用 NEXUSOPS_KNOWLEDGE_BIN 覆盖（与 NEXUSOPS_RULES_BIN 同一契约模式）。
#
# 接入方式：
#   前端（husky 管理）：.husky/pre-commit 加 `bash scripts/commit-gate.sh`
#   无 npm 仓库：.git/hooks/pre-commit 追加一行 `bash scripts/commit-gate.sh`
#
# 用法: commit-gate.sh（无参数；strict 拦截语义见 CLI --failure-mode）
set -uo pipefail
bin="${NEXUSOPS_RULES_BIN:-nexusops-plugins}"
if command -v "$bin" >/dev/null 2>&1; then
  "$bin" commit || exit $?
else
  echo "[WARN] nexusops-plugins CLI 不可用，提交纪律门已跳过（安装团队 CLI 后重试，或设 NEXUSOPS_RULES_BIN）" >&2
fi

# docs 门：暂存区动了 docs/ 且 docs 根存在才跑（全量扫知识库，跨文件规则如链接完整性要求全树绿）
kbin="${NEXUSOPS_KNOWLEDGE_BIN:-nexusops-knowledge}"
if ! command -v "$kbin" >/dev/null 2>&1; then
  exit 0
fi
root="$(git rev-parse --show-toplevel 2>/dev/null || true)"
if [ -n "$root" ] && [ -d "$root/docs" ]; then
  if [ -n "$(git -C "$root" diff --cached --name-only -- docs/)" ]; then
    "$kbin" docs check || {
      echo "[WARN] docs 知识库机检未通过：修完上面列出的必须修复项再提交（明细重看：nexusops-knowledge docs check）" >&2
      exit 1
    }
  fi
fi
