---
description: "当用户要「UI 设计、页面重设计、出线框与设计规格、设计系统接入」时使用。"
argument-hint: '<页面/组件/流程或设计目标，如：重设计结算页>'
allowed-tools: Agent, Skill, Read, Write, Edit, Grep, Glob, Bash, TodoWrite, AskUserQuestion
---

# /superteam:ui

主会话当交付流程负责人：摸现状、定范围与落点、调度 `superteam:uiux-designer` 出规格、按需调 `superteam:uiux-reviewer` 评审。UI 专业方法与判据归 `ui` 插件；本入口只做敏捷流程调度、门控与记录，不写线框、令牌、组件规格和代码。

## 开工

先用 Skill 工具加载 `superteam:agile-delivery-flow`。

1. 用 TodoWrite 建阶段清单。
2. 向用户预告要拍板的点：设计资产现状与是否先跑设计系统专项、参考板用哪几个产品、规格要不要确认、实现后视觉验收由谁做。
3. 收尾给下一步：规格确认后 `/superteam:director` 落码；用户要求直接落码时，落码后必须补实现后视觉验收。

## 流程总览

| 阶段 | 产物 | 完成标准 |
| --- | --- | --- |
| 摸现状 | 项目设计资产现状 | 令牌、组件库、设计资产与目标页面都看过；缺需求就问 |
| 设计资产核对 | `PRODUCT.md`、`DESIGN.md`、`design-tokens.json` 现状 | 已有沿用；缺设计系统 → 转 `/ui:tokens` 或 `/ui:document` 专项，或如实标注跳过 |
| 参考板 | `REFERENCE.md`（按 `ui:ui` 判据需要时） | 新设计/重设计满足 `ui:ui` 参考板条件 |
| 定范围与落点 | 范围、落点、真相落点 | 明确新建 / 重设计 / 单点改造；只出规格 |
| 派 designer | 设计规格与状态契约 | 满足 `ui:ui` 交付判据与 `superteam:uiux-designer` 产出契约 |
| 规格评审 | verdict | 只判规格；CONDITIONAL_PASS 不落码 |
| 实现后视觉验收 | verdict | 有 after 渲染截图；对照参考板；PASS 才能说完成 |
| 自查与输出 | 报告 | 自查门全过；路径、结论、待确认、下一步齐 |

## 适用范围

| 情况 | 动作 |
| --- | --- |
| 新页面、组件、流程设计，或既有界面重设计 | 走本链 |
| 要出可落地规格：线框、令牌、组件或浮层、响应式、状态、文案 | 走本链 |
| 需求还没定 | 转 `/superteam:design` |

- 设计对象或目标说不清，就问用户。
- 这里的「图」指设计稿或实现后渲染截图；现状截图只作基线，不作评审通过依据。

## 摸现状

读上下文，摸现状：令牌、组件库、设计资产与目标页面都看过；缺需求就问用户。状态契约的落点、增量与产消分工见 `superteam:agile-delivery-flow` 的 `references/ui-artifact-integration.md`。

## 设计资产核对

- 项目已有 `PRODUCT.md`、`DESIGN.md`、`design-tokens.json` 就沿用，不重复初始化。
- 缺设计系统或需要重构时 → 提示先跑 `/ui:tokens` / `/ui:document` 专项；用户要求带着现状继续时，如实标注缺口并继续，不阻断。
- 设计系统建设/重构不在本链内执行。

完成标准：已有资产已读；缺口与跳过项如实标注。

## 参考板

参考板条件与收集方法归 `ui:ui`：

- 新设计或重设计：由主会话或 designer 按 `ui:ui` 收集 2 到 3 个真实产品内界面，写进 `.claude/delivery/<id>/design/REFERENCE.md`，写到版式层参考点。
- 局部改造、组件调整、已有设计系统内的优化：按 `ui:ui` 沿用 `DESIGN.md` 与既有规格，不强制新建参考板。
- 未满足 `ui:ui` 的参考板条件时，不派 designer、不进入设计规格。

完成标准：新设计/重设计的参考板有 2 个以上产品内界面，参考点写到版式层。

## 定范围与落点

- 明确是新建、重设计还是单点改造。列出影响的页面、组件、流程。记录有没有设计稿或截图。
- 只出规格，不写代码。用户要求直接落码时，走「实现后视觉验收」分支，不能省。
- 落点按项目 `AGENTS.md` 的「文档落点」。没有约定时，默认在会话内交付；用户要求落盘，就写 `.claude/delivery/<id>/design/UI-DESIGN.md`。没有卡就先建轻量卡。
- 设计系统要产四件：版式骨架、令牌、状态契约、可执行约束清单。只产 prose 不算完成。

完成标准：明确新建 / 重设计 / 单点改造；只出规格。

### 真相落点

- 令牌：放项目根 `design-tokens.json`。`DESIGN.md` 不复制值。
- 版式骨架：决策与理由写 `DESIGN.md` 的「版式骨架」节；数值落 `design-tokens.json` 的 `layout` / `density` 组。
- 状态契约：正式位置 `features/<epic>/<feature>/ui-states.json`（Feature 级，一个 Feature 一份，多 Story 共享）；草稿放 `.claude/delivery/<id>/design/ui-states.json`。由 designer 返回契约内容，主会话验收后用 `superteam:ui-states` 校验并落盘。
- 可执行约束：每条硬约束标成 `lintable`、`testable` 或 `review-only`。

## 派 designer

传这些输入：

- 设计对象、目标、范围。
- 参考板路径与参考点（按需）。
- 项目上下文：`PRODUCT.md`、`DESIGN.md`、`design-tokens.json`、既有 `ui-states.json`、组件库、品牌约束、页面现状。
- 状态契约落点路径与本次涉及的 Screen 范围；Feature 已有契约时说明只做增量。
- 重设计时，附现状评审结论（如有）。

验收按 `superteam:uiux-designer` 的「产出」与 `ui:ui` 的完成判据逐项核。浮层和确认必须给规格，禁原生浏览器弹窗。

完成标准：参考板（如需要）、骨架决策、母题、交互面、浮层、令牌、约束、状态契约齐。

## 规格评审

有设计稿或实现前截图时：

- 调 `superteam:uiux-reviewer` 的视觉模式，按它的模式与调用表出结论；传设计稿或截图、参考板、设计规格、项目令牌。
- 结论只算规格 verdict，写「规格 PASS」或「规格 CONDITIONAL_PASS」，不写实现 PASS。
- 规格 CONDITIONAL_PASS 或 FAIL：回 designer 修一轮；第二轮仍不过，列问题交用户。
- 用户要求跳过规格评审直接落码：记录在 `DECISIONS.md`，落码后补实现后视觉验收。
- 没有设计稿或实现前截图：说明「规格评审无图，已跳过」，不算规格通过。

完成标准：规格 verdict 已记；CONDITIONAL_PASS 不进入落码，除非用户显式接受并记录。

## 实现后视觉验收

本会话写了 UI 代码，或用户要求直接落码时，完成前必须做：

- 用 playwright-cli 或 chrome-devtools 截 after 图，断点至少 1440 / 1024 / 768 / 390。
- 调 `superteam:uiux-reviewer` 视觉模式，按它的模式与调用表判；传 after 截图、参考板、规格、项目令牌。
- PASS 才能说完成；CONDITIONAL_PASS 或 FAIL 回 developer 修一轮。
- 截图工具不可用：记 `SKIP(未验: 工具不可用)`，不得说完成。

完成标准：有 after 渲染截图与 reviewer verdict；PASS 或明确记未验。

## 自查门

逐条过，任一不过就返工。

- 设计资产已核对；缺设计系统 → 已转 `/ui:tokens` / `/ui:document` 专项或如实标注跳过。
- 参考板满足 `ui:ui` 的参考板条件（新设计/重设计）。
- designer 产出满足 `ui:ui` 的完成判据（含所需版式骨架决策表与参考依据）。
- 风格锚定已分析：有 `preset:` 锚，或按方向法定向。令牌来自 `design-tokens.json`。
- 可执行约束清单每条有执行方式。没有「只有文档没有门」的硬约束。
- 令牌已落 `design-tokens.json`，`DESIGN.md` 没有令牌值副本。
- `ui-states.json` 按 Screen 适用性列出 coverage 项：适用项 covered 并指向状态，不适用项可 n-a 加理由或不列；按 `superteam:ui-states` 校验通过，位置正确；增量修改未重写其他 Screen。
- 规格评审 verdict 已记；CONDITIONAL_PASS 没有进入落码，除非用户显式接受并记录。
- 本会话写了 UI 代码时，实现后视觉验收已做，PASS 或明确记未验。
- 没臆造业务规则。站内文件用相对链接，禁绝对路径。

## 输出

- 先说结论，再给证据，再列跳过项和原因，最后列待拍板事项。
- 用户能看到的文字不出现内部代号。评审结论翻成结果语言。
- 给设计规格、评审结论、待确认点、置信度。待确认点逐条写：问题、为什么需要决策、建议含推荐、回退。
- 有交付卡时，把参考板、UI 设计稿和评审结论的路径补进 `INTENT.md` 或 `DESIGN.md`。verdict 落 `SUMMARY.md`，整改项落 `DECISIONS.md`。
- 没有卡时，需要留档就建轻量交付卡，记 `DECISIONS.md`。
- 下一步：落码用 `/superteam:director` 或对应 developer。补需求用 `/superteam:design`。令牌或红线没接上，先跑项目更新入口。

完成标准：路径、结论、待确认、下一步齐。
