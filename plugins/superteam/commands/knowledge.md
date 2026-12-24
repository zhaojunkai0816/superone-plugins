---
description: "知识库治理（手动触发）：按模式做诊断审计、格式整理或生命周期治理。"
argument-hint: "<模式或范围，如：audit / organize / curate；可省略，默认 audit>"
allowed-tools: Read, Write, Edit, Glob, Grep, Bash, Agent, Skill, TodoWrite, AskUserQuestion
---

# /superteam:knowledge —— 知识库治理

本命令是知识库的统一入口，按模式读对应执行明细，不把三套流程堆进正文。

## 开工

- 加载 `superteam:project-knowledge`（MANDATORY）。
- 用 TodoWrite 建三阶段：分诊、执行、收尾。进入置 in_progress，完成置 completed。
- `$ARGUMENTS` 分诊模式：

| 模式 | 适用 | 写盘 |
| --- | --- | --- |
| `audit` | 只诊断，看结构、覆盖、深度、格式、保鲜 | 不写项目文件 |
| `organize` | 格式规范化、分组归位、按域补全 | 确认后写 |
| `curate` | 保留、归位、蒸馏、删除、归档 | 确认后写 |

- 没说模式默认 `audit`；说不清用 AskUserQuestion 问一次。
- 报告目录缺省 `.claude/reports/superteam/knowledge/<mode>/<YYYYMMDD-HHmmss>/`；先建目录并确保 `.claude/reports/.gitignore` 存在。
- 开跑预告决策点：模式、范围、是否写盘。用户说「只看方案」时只出方案。

## 执行

按模式读对应执行明细，按其中步骤执行：

- audit：读 `${CLAUDE_PLUGIN_ROOT}/references/knowledge/audit.md`，只诊断，不写项目文件。
- organize：读 `${CLAUDE_PLUGIN_ROOT}/references/knowledge/organize.md`，先出方案，确认后改格式与归位。
- curate：读 `${CLAUDE_PLUGIN_ROOT}/references/knowledge/curate.md`，先出生命周期方案，确认后保留、归位、蒸馏、删除或归档。

`${CLAUDE_PLUGIN_ROOT}` 不可用时用 Glob 定位 `**/superteam/references/knowledge/<mode>.md`。
报告统一落报告目录；每份报告首行给结论，第二行给下一步。

## 门控与失败

- 结论三态：`PASS`、`FAIL(原因)`、`SKIP(原因)`。`SKIP` 细分替代补验、未验、不适用。
- 同一阶段重派上限 1 次；仍失败就停下问用户。
- 停下问人的条件：删除、合并、范围变化、报告目录不可写。
- 只写报告目录；项目文件由主会话确认后落盘，逐文件 Read 后 Edit，禁脚本批量替换。
- 删除与归档只标 `delete-candidate`，人工核对存活副本后处置。

## 收尾

- 第一句给结论：健康、需整理、需治理，或仍有未验项。
- 给报告路径与下一步精确命令：audit 后走 organize 或 curate；organize 或 curate 后复跑 audit。
- 用户可见文本说人话，内部指标名只留在证据表。
