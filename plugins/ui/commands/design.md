---
description: "当用户要「设计新页面或新功能界面、完整重设计现有页面、出界面设计方案与实现」时使用。"
argument-hint: '<页面/组件/流程或设计目标，如：设计新的订单管理页 / 重设计结算页>'
allowed-tools: Skill, Read, Write, Edit, Grep, Glob, Bash, Agent, TodoWrite, AskUserQuestion
---

# /ui:design

新建页面、功能或完整界面，或按用户明确意图做重设计。先定体验结构与视觉方向，再出设计规格；范围内可按交付要求完成实现。

## 开工

- 用 Skill 工具加载 `ui:ui`，按需读 `references/design-principles.md`、`references/experience-architecture.md`、`references/visual-design.md`、`references/design-deliverables.md` 与 `references/interface-patterns.md`。
- 用 TodoWrite 建阶段清单：判意图、读现状、架构与方向、出规格、检查、收尾。
- 先判意图：新建表面 / 完整重设计 / 既有世界内扩展；精修与局部调整不在此展开。向用户确认范围、参考板与交付深度。

## 流程

1. **读现状**：`PRODUCT.md`、`DESIGN.md`、`design-tokens.json`、组件库、既有页面与规范；新设计/重设计按 `references/design-deliverables.md` 建参考板（2–3 个真实产品内界面 + 参考点），缺参考板不进设计规格。
2. **体验架构**：判界面模式（Persuade / Operate / Read / Experience）；梳理任务、信息架构、页面结构与交互模型；出「版式骨架决策表」。
3. **视觉方向**：既有世界内扩展就沿用；新视觉或重设计从产品与受众推导方向，写清方向主张、视觉语言与首屏构图，不套类别模板。创建/替换视觉方向或改动版式骨架决策时，把母题、方向、`preset:` 锚与版式骨架决策写进 `DESIGN.md`（已有内容先展示确认再改，不写令牌值）；页面级细节留设计规格，不进 `DESIGN.md`。
4. **出规格/实现**：按设计规格九项产出（可裁剪项列出理由）；需要实现时遵守设计硬约束与状态、响应式、可达性、文案要求，不编造事实内容。
5. **检查**：对照 `references/visual-design.md` 质量底线与 `references/design-criteria.md` 自查；真实渲染与状态证据可查，未验项如实标注。
6. **收尾**：交付内容按五类交付（可合并），列改动文件、证据、待确认与未验项。

## 边界

- 精修既有界面或局部调整不走完整新设计，不借重设计之名改掉用户要求保留的部分。
- 不发明业务规则与 AC；不擅自重构令牌体系（需要时另走设计系统治理）；不改写调用方契约。
- 结论先行：先给设计结论与交付物路径，再列依据与待确认项。
