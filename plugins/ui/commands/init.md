---
description: "当用户要「初始化 UI 工作上下文、梳理产品与用户、补齐 PRODUCT.md 中的 UI 基础信息」时使用。"
argument-hint: '<项目或 UI 上下文目标，如：为新项目梳理 UI 上下文 / 补齐现有产品信息>'
allowed-tools: Skill, Read, Write, Edit, Grep, Glob, Bash, TodoWrite, AskUserQuestion
---

# /ui:init

为项目建立或更新 UI 工作需要的产品上下文，产出或更新根 `PRODUCT.md`。只记录产品事实与约束，不发明视觉世界；`DESIGN.md` 与令牌不在本命令做 → `/ui:document`（完整设计文档）、`/ui:design`（视觉方向与版式骨架决策）、`/ui:tokens`。

## 开工

- 用 Skill 工具加载 `ui:ui`，按其 `references/experience-architecture.md`「产品上下文」节执行。
- 用 TodoWrite 建阶段清单：读现状、问缺口、落文件、收尾。

## 流程

1. **读现状**：扫仓库证据——产品文档与文案、包与配置、功能/流程/路由/角色、品牌资产、平台与可达性信号、已有 `PRODUCT.md` / `DESIGN.md`；仓库证据是假设，不是已批准事实。
2. **问缺口**：已有 `PRODUCT.md` 时只问过期或缺失字段，不重开已确认字段；缺失时围绕主用户与场景、产品目的与独特机制、必须保留的约束与资产问 1–2 轮（每轮 2–3 个问题）。不询问配色、字体或审美方向；用户主动提供的绑定约束记入 Brand Commitments 即可。
3. **落盘**：按字段写入 `PRODUCT.md`：Platform、Users、Product Purpose、Positioning、Operating Context、Capabilities and Constraints、Brand Commitments、Evidence on Hand、Product Principles、Accessibility & Inclusion；无关字段直接省略，未决事实写未决，不编造。已有文件先展示变更再写，不静默覆盖。
4. **收尾**：用 TodoWrite 关单；汇报已确认事实、未决项与文件路径。

## 边界

- 不写代码、不改页面、不创建令牌或设计系统；不把视觉方向或页面方案混进产品上下文。
- 无交互回答机制时按显式 Brief 推断并逐条标假设，在首条回复说明替代做法。
- 结论先行：先给摘要与文件路径，再列待确认点。
