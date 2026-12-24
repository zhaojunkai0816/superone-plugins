#!/usr/bin/env bash
# Gate0 版本门禁薄入口：规则实现在 nexusops-plugins CLI（`version check`，VER01–VER03）。
# 本门只冻结版本字段，不检查 CHANGELOG；功能点记录与发版建议纪律在 versioning.md。
# MODE / POM_SYNC 由项目接入时改写（接入见项目初始化流程的版本模块）：
#   MODE=freeze  （唯一标准）Unreleased 累积 + 发布点统一发版——普通提交禁带版本字段变更（发版提交 --no-verify 过）
#   持续部署服务（发布=deploy，版本只作记录）可不接本门禁
#   POM_SYNC=1   Maven 字面版本布局（根有 pom.xml）——追加多模块一致性检查
# CLI 缺失时如实提示并放行（不因工具缺失卡住提交；安装团队 CLI 后重试）。
#
# 接入方式：
#   前端（husky 管理）：.husky/pre-commit 加 `bash scripts/version-gate.sh`
#   无 npm 仓库：.git/hooks/pre-commit 追加一行 `bash scripts/version-gate.sh`
#   （core.hooksPath 已设则加到该目录的 hook；.git/hooks 不进版本库，重克隆重跑一次接入即可）
set -uo pipefail
MODE="${VERSION_GATE_MODE:-freeze}"
POM_SYNC="${VERSION_GATE_POM_SYNC:-0}"
bin="${NEXUSOPS_RULES_BIN:-nexusops-plugins}"
if ! command -v "$bin" >/dev/null 2>&1; then
  echo "[WARN] nexusops-plugins CLI 不可用，版本门禁已跳过（安装团队 CLI 后重试，或设 NEXUSOPS_RULES_BIN）" >&2
  exit 0
fi
args=(version check --mode "$MODE")
if [ "$POM_SYNC" = "1" ]; then
  args+=(--pom-sync)
fi
exec "$bin" "${args[@]}"
