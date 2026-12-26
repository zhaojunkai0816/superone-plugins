---
description: "当用户要「记录现有设计系统、把现有界面整理成 DESIGN.md、补齐设计文档、对齐设计与代码」时使用。"
argument-hint: '<目标，如：为现有产品整理 DESIGN.md / 把设计系统文档化>'
allowed-tools: Skill, Read, Write, Edit, Grep, Glob, Bash, TodoWrite, AskUserQuestion
---

# /ui:document

逆向记录项目已有的视觉设计系统，形成可读的 `DESIGN.md`：视觉母题、色彩与字体角色、版式骨架决策、组件语义与使用规则。记录现状，不擅自改变设计系统。

## 开工

- 用 Skill 工具加载 `ui:ui`，读 `references/design-systems.md` 的「设计系统文档化（document）」与 `references/design-tokens.md`。
- 用 TodoWrite 建阶段清单：找资产、抽事实、问语言、写文档、复核。
- 已有 `DESIGN.md` 先展示给用户，确认 refresh / overwrite / merge 后再写，不静默覆盖。

## 流程

1. **找设计资产**：按优先级扫描 CSS 自定义属性、Tailwind 配置、CSS-in-JS 主题、令牌文件、核心组件、全局样式与可用时的计算样式。
2. **抽事实现状**：颜色角色、字体角色与尺度、间距与布局、阴影层级、圆角与边框、组件解剖与状态；只记录真实复制使用与复用，不发明未使用令牌或缺失组件。令牌值如有则指向 `design-tokens.json`，不在文档复制。
3. **确认定性语言**：最多两轮问题，确认创意母题/视觉方向、色彩命名、层级哲学与已确认的反向约束；已有 `PRODUCT.md` 的持久约束直接沿用。
4. **写 DESIGN.md**：按 Overview / Colors / Typography / Layout / Elevation & Depth / Shapes / Components / Do's and Don'ts 组织，省略无关节，不编造规则；视觉意图与使用语境写正文，规范值引用令牌文件。
5. **复核收尾**：展示全文与关键命名/规则，说明哪些是确认事实、哪些是推断；列出待确认与未覆盖项。

## 边界

- 只记录与解释现有系统，不重设计视觉、不改业务代码、不把令牌值写进 `DESIGN.md`。
- 不把页面级策略写进设计系统文档；不编造不存在的设计规则来填满章节。
- 结论先行：先给文档路径与摘要，再列待确认项。
