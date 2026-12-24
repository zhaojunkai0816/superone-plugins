---
description: 已有项目的标准初始化（手动触发）：扫现状、按装配决策生成 AGENTS.md / docs / MEMORY / 机制 rules / project-workspace，装验证门禁。设计判定加载 better-project:project-harness；执行步骤在本命令。新项目先走 /superteam:project-new（骨架 + 本流程）。
argument-hint: '<初始化范围，如：只建上下文 / 老项目上车 / 只扫描看方案>'
allowed-tools: Read, Write, Edit, Grep, Glob, TodoWrite, AskUserQuestion, Skill, Bash(python3 ${CLAUDE_PLUGIN_ROOT}/scripts/*), Bash(python ${CLAUDE_PLUGIN_ROOT}/scripts/*), Bash(nexusops-knowledge *), Bash(nexusops-plugins config *), Bash(claude plugin *), Bash(git *)
---

# /superteam:project-init —— 已有项目标准初始化

加载 `better-project:project-harness`（MANDATORY）取目标形态与设计判定；执行步骤在本命令。新项目先跑 `/superteam:project-new` 落工程骨架。机械检查用 `${CLAUDE_PLUGIN_ROOT}/scripts/scan.py` 与 `validate.py`。

## 开工

- 用 TodoWrite 建四阶段：盘点、决策、落盘、校验。进入置 in_progress，完成置 completed。
- 向用户预告要拍板的点：装配决策清单、版本模块、分支保护。
- `$ARGUMENTS` 当自由文本理解。只说「只扫描」「先看方案」时，阶段一结束后停下出方案，不落盘；说「只补缺失」时跳过已有产物，只补缺口。
- 重操作开工报预估：全量扫描一次、每栈规则填实一轮。

## 阶段一 · 盘点

1. 跑确定性扫描，拿项目现状：

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/scan.py" --root <项目根> --format json
```

输出分 config、memory、rules、scripts、docs、hooks、version、links 八节，`warn` 与 `missing` 是候选缺口，`unknown` 是 CLI 不可用，交阶段二判定。

2. 已有产物先校验，记 ERROR 作为重生成或补缺的依据：

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/validate.py" agents <项目根>/AGENTS.md
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/validate.py" workspace <项目根>/.claude/commands/project-workspace.md
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/validate.py" config <项目根>
```

3. 输出方案摘要：扫到的栈、已有载体、缺口清单、建议装配方案。完成判据：八节扫描结果与校验 ERROR 都进了摘要。

## 阶段二 · 装配决策

读 `${CLAUDE_PLUGIN_ROOT}/references/init/assembly-decisions.md`，按知识库、版本模块、提交溯源、分支保护、规则预设逐项给推荐，用 AskUserQuestion 一次确认（单次不超过 4 题，超了分批）。用户已明确说过的项不重复问；用户说「你看着办」仍给推荐方案并显式确认一次。完成判据：五项都有确认结果或「跳过」记录。

## 阶段三 · 落盘

### 上下文骨架

- AGENTS.md：用 `scripts/templates.py` 复制模板，再按扫描结果填实技术栈、目录结构、本地开发命令与项目红线；不凭记忆写。体量 100–200 行，`validate.py agents` 退 0。
- docs：跑 `nexusops-knowledge docs new readme` 建根；知识目录只在确认后建，标准目录名不可自造。
- MEMORY：`nexusops-knowledge memory init` 建空索引，`memory new` 加条目，`memory check` 校验；`.gitignore` 补 `.claude/memory/` 与 `MEMORY.md`。
- project-workspace：用模板生成 `.claude/commands/project-workspace.md`，按项目实际填基线、依赖、插件与 hooks 步骤；`validate.py workspace` 退 0。

### 机制 rules

- `verification-gates.md`：按检测到的栈从 `${CLAUDE_PLUGIN_ROOT}/references/init/verification-gates.md` 填实真实命令与模块名；填完删掉模板素材（各栈命令速查、未启用版本模块的条目、通用示例）。
- `known-bad-patterns.md`：复制模板，按栈补 3–5 条项目特有红线。
- `collaboration-contract.md`：从 `superteam:collaboration-contract` 的 `collaboration-contract.md` reference 整文件复制。
- 版本模块：确认启用时写 `project.yaml` 的 `nexusops.version.enabled: true`，在「门禁与接入」阶段装 `version-gate.sh`；不生成 `versioning.md`。

### 配置与插件

- `project.yaml`：缺则复制 `project.example.yaml` 填实。必落键 `project.name`、`rules.provenance.enabled`、`rules.push.protected_branches`、`knowledge.enabled`；按方案补 `preset`、`rules.lint.scan_paths`、`autotest_loop`。已存在只补缺键，不覆盖。
- `project.local.yaml` 与 `.example`：机器私有 KEY 收口，`nexusops.env` 只放占位符；`.gitignore` 排除 local 文件。细节读 `${CLAUDE_PLUGIN_ROOT}/references/init/plugin-enablement.md`。
- `.claude/settings.json`：python3 最小 merge 补 `extraKnownMarketplaces`、`enabledPlugins` 子集与 `worktree.baseRef: head`；round-trip 校验失败还原不落盘。缺装插件由主会话 `claude plugin install <id>@<所属市场> --scope project` 补装（团队插件 `@nexusops-team-plugins`，通用插件 `@nexusops-plugins`）。

### 门禁与接入

- 装 Gate1：

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/install-git-hooks.py" --project <项目根> [--husky <子包>/.husky]
```

落 `scripts/` 的 `commit-gate.sh`、`check-ai-signature.sh`、`provenance.mjs`，接 pre-commit、commit-msg、post-commit。安装器退 2（hooks 不在项目内、非 git 仓）时停下如实报告，不绕过、不在项目外写 hook。

- 版本模块启用：复制 `version-gate.sh` 到 `scripts/`，固定 `freeze`，Maven 字面布局 `POM_SYNC=1`，自动接 pre-commit。
- 旧观测脚手架清理：`.claude/settings.json` 里 command 指向 `.claude/observation/scripts/obs-capture.sh` 的条目，确认后移除；旧目录只提示归档，不自动删。

## 阶段四 · 校验与报告

1. 复跑三条校验，全部退 0 才算过：

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/validate.py" agents <项目根>/AGENTS.md
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/validate.py" workspace <项目根>/.claude/commands/project-workspace.md
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/validate.py" config <项目根>
```

2. 复扫 `scan.py`，对比阶段一，确认候选缺口已清或注明跳过原因。
3. 报告写 `.claude/reports/superteam/init-<YYYYMMDD>.md`：装配决策、落盘清单、校验结果、跳过项与原因。
4. 收尾给下一步精确命令：日常对账用 `/superteam:project-sync`，开始交付用 `/superteam:director`，并附一行理由。

## 门控与失败

- 结论三态：`PASS`、`FAIL(原因)`、`SKIP(原因)`。CLI 或脚本缺失时给安装命令并标 `SKIP(未验: 原因)`，不伪造结果。
- 返工上限两轮；两轮后仍不过，停下向用户报告剩余问题，不继续盲改。
- 要覆盖已有产物、删除文件或扩大范围时先问再动。
- 用户中途改主意时按新决策重跑阶段二，不带着旧方案落盘。
