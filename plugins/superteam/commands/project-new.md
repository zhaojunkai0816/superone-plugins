---
description: 项目初始化（手动触发）：新项目落工程骨架并建 AI 上下文，已有项目只建上下文；只初始化，不写业务代码。
argument-hint: '<项目名或一段说明，如：新建一个 Java + React 电商项目；已有项目可加一句「只建上下文」>'
allowed-tools: Skill, Read, Write, Edit, Grep, Glob, Bash, TodoWrite, AskUserQuestion
---

# /superteam:project-new —— 项目初始化（骨架 + 上下文）

## 开工

- 用 TodoWrite 按阶段建清单：判定 → 骨架 → 上下文 → 汇总，进入置 in_progress、完成置 completed。
- 开跑先预告决策点：按新建还是只建上下文、栈与版本确认、上下文装配决策；这些都在骨架与上下文流程里用 AskUserQuestion 收，不在这里预设。
- 理解 `$ARGUMENTS`：把它当项目名或一段说明；已有项目可加一句「只建上下文」跳骨架。

## 判定新 / 旧项目

项目根已有构建文件（`pom.xml`、`build.gradle`、`package.json`、`pyproject.toml`、`go.mod` 等）或非空源码目录即已有项目，空目录或无构建文件为新项目。

## 骨架（仅新项目或用户确认重建）

- 新项目加载 `superteam:project-scaffold`（MANDATORY），执行其「新建」全流程：其中的 AskUserQuestion 确认步骤照常，不裁剪，禁瞎猜栈、禁默认暗落版本。
- 已有项目用 AskUserQuestion 问「是否仍按新建重建骨架」（默认否），否则跳过，只建上下文。
- 只要骨架不建上下文时明确告知可只用 `superteam:project-scaffold`「新建」，本命令默认两者都做。

## 上下文（按 `/superteam:project-init` 步骤执行）

- Read `${CLAUDE_PLUGIN_ROOT}/commands/project-init.md`（变量不可用时 Glob 定位 `**/superteam/commands/project-init.md`），按其步骤执行；方法论由它加载 `better-project:project-harness`。带上项目根、新旧项目、骨架是否已落、用户原始描述。
- 扫描、AskUserQuestion 收决策、按决策落盘都在主会话按该流程完成，入口不代替它提问。已有项目也可直接跑 `/superteam:project-init`（同款流程，免骨架判定）。
- 用户明说「只扫描 / 先看方案」时按其「扫描」模式只出装配方案，不写盘；「待确认」项问清后按其「执行」模式补跑，仍缺的列为遗留，不阻塞其余产物。

## 门控与失败

- 判定与骨架按三态收口：通过进入下一阶段，失败（如栈确认被拒、骨架落盘报错）停下报告缺什么，未确认项如实标注后继续其余。
- 骨架重建前必须用户确认；上下文覆盖既有 `AGENTS.md`、`docs`、`rules` 需决策授权，未授权只补缺不覆盖。
- 同一阶段重派上限 1 次，仍失败停下问用户；停下问人的条件：栈或版本确认、覆盖既有上下文、骨架重建。

## 收尾

- 给报告：骨架结果、上下文文件清单（生成或跳过）、装配方案、待确认与遗留。
- 下一步精确命令（可直接粘贴 + 一行理由）：同步漂移走 `/superteam:project-sync`，起交付走 `/superteam:director`。
- 边界：骨架只含基础设施、必配基础组件与健康检查，禁业务代码；上下文不覆盖既有产物（授权覆盖除外）；不碰业务源码。
