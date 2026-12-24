---
description: 存量项目工程标准对账与迁移（手动入口）：按 project-scaffold 的 references 标准扫项目现状，缺项补齐、版本漂移迁移、注释门与 lint 圈范围补齐、质量度量 CLI 检查，冒烟复验出对账报告。当用户要「存量项目对表标准、补齐配置、配置体检、版本落后要不要升、工具链迁移（black 换 ruff 等）、老项目上车对骨架、质量门补齐」时使用。
argument-hint: <对账范围，如：全部部件 / 仅后端 Python / 仅前端>
allowed-tools: Read, Write, Edit, Grep, Glob, Bash, TodoWrite, AskUserQuestion, Skill
---

# /superteam:project-migrate —— 存量项目工程标准对账与迁移

## 开工

- 加载 `superteam:project-scaffold`，流程、判定与交互纪律全在该 skill：对账按其「对账」执行，版本与工具链迁移按其「版本基线迁移（按栈）」节，本命令不复述流程。
- 用 TodoWrite 按 skill「对账」的步骤建清单：确认范围 → 扫现状 → 逐项对表 → 确认后补齐 → 冒烟复验 → 质量度量 CLI → lint 圈范围 → 报告，进入置 in_progress、完成置 completed。
- 理解 `$ARGUMENTS`：当对账范围理解（如「仅后端 Python」「全部部件」），缺省为全部部件，开工报一句。
- 开跑先预告决策点：补齐项、版本漂移迁移、lint 圈范围；重操作先报预估。

## 执行

- 缺项与版本漂移在用户确认后动；形态或换栈偏移只识别不实施，指路 architect 或 `/superteam:director`。
- 交互纪律照 skill 执行，不在本命令另立规则。

## 门控与失败

- 每项对表按三态收口：通过进入下一项，失败记原因继续其余不中断，未验（CLI 缺失、无基线）如实标注。
- 冒烟复验失败即停下报告，不带着坏构建出报告；同一项重派上限 1 次，仍失败停下问用户。
- 停下问人的条件：补齐动作、版本迁移、lint 圈范围变化、覆盖既有配置。

## 收尾

- 出对账报告：分类计数、补齐清单、冒烟证据、保留偏离（含理由与复评期限）。
- 下一步精确命令：把补齐项同步进 `AGENTS.md` 与项目上下文走 `/superteam:project-sync`，让地图跟工程现状一致。
