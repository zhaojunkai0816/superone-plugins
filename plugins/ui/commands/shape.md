---
description: "当用户要「先规划界面设计方案、梳理流程与体验结构、出设计 Brief 但暂不写代码」时使用。"
argument-hint: '<页面/功能/流程或规划目标，如：先规划审批中心的交互方案 / 给我一份定价页设计 Brief>'
allowed-tools: Skill, Read, Grep, Glob, Bash, TodoWrite, AskUserQuestion
---

# /ui:shape

在动手实现前把该做什么、怎么组织体验、往哪个方向设计定下来，返回经确认的设计 Brief。只做发现、方向与 Brief，不写代码、不落视觉实现。

## 开工

- 用 Skill 工具加载 `ui:ui`，读 `references/design-principles.md`（设计探索与何时问用户）与 `references/experience-architecture.md`；产出结构按 `references/design-deliverables.md`。
- 用 TodoWrite 建阶段清单：发现访谈、定方向、写 Brief、确认。

## 流程

1. **发现访谈**：每轮 2–3 个相关问题，通常一轮足够；问主目的与问题、具体用户与处境、成功标准、产品独特性；材料未决时再问真实内容范围、重要状态、保真度与范围、什么不能动、绑定约束。不向用户要 CSS 数值或套用风格标签。
2. **定体验方向**：判界面模式；新表面/替换视觉时按 `references/design-principles.md` 的设计探索法形成候选方向并选定；既有世界内扩展沿用其结构，只解决新增目的、内容、层级、状态与交互。
3. **写 Brief**：用最小可用结构写清——任务与用户（含模式）、结果与证明、选定方向（视觉权威、结构/交互主张、首屏与焦点时刻）、范围与边界（含明确不做项）、状态与内容范围、交互与布局意图、约束与开放决策。任务清晰时 3–5 条即可，模糊或多屏时才用完整结构。
4. **确认并停止**：展示 Brief 请用户确认或一轮修正，然后停止；不进入实现与持久化。

## 边界

- 不写代码、不创建或修改 `DESIGN.md`/`design-tokens.json`、不提交视觉实现。
- 无交互回答机制时明确标约定假设并返回 Brief。
- 结论先行：先给 Brief 摘要与方向，再列开放决策。
