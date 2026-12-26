---
description: "当用户要「建立、重构或治理设计令牌、design tokens、主题变量、接入令牌漂移门」时使用。"
argument-hint: '<目标，如：初始化设计令牌 / 重构现有主题令牌 / 检查令牌漂移>'
allowed-tools: Skill, Read, Write, Edit, Grep, Glob, Bash, TodoWrite, AskUserQuestion
---

# /ui:tokens

建立、整理或重构项目设计令牌体系：`design-tokens.json` 是令牌唯一真相，生成物是消费入口，漂移检查是门禁。只做令牌与生成链路，不改业务页面。

## 开工

- 用 Skill 工具加载 `ui:ui`，读 `references/design-systems.md` 的「接入设计令牌（四步）」「存量迁移」「异常与降级」与 `references/design-tokens.md`。
- 用 TodoWrite 建阶段清单：认现状、定方案、落令牌、接生成与门禁、验证。
- 先判断是初始化、整理还是重构，以及项目是否已有令牌/主题/组件库；向用户确认替换范围与不动部分。

## 流程

1. **认现状**：读 `DESIGN.md`、`design-tokens.json`、CSS 变量、Tailwind 主题、CSS-in-JS 主题、组件库与现有样式；没有令牌体系时从现有组件反推最小 colors + typography，再逐步补全。
2. **定方案**：按语义角色与分层设计令牌（primitive / semantic / component），命名用 kebab-case 语义名；确定主题切换只换语义值、组件只引用语义令牌；多前端共用根 JSON。
3. **落入项目**：更新或新建根 `design-tokens.json`；把插件脚本 `skills/ui/scripts/design-tokens.mjs` 拷到项目 `scripts/design-tokens.mjs`（已存在则逐字比对后覆盖）；在 `package.json` 加 `tokens:generate` 与 `tokens:check`。
4. **接生成与门禁**：跑 `validate` 与 `generate`；全局 CSS 改为引用生成物；lint/CI 接 `tokens:check`；按 `references/design-lint.md` 把设计红线接进 eslint（如任务范围包含）。
5. **验证与收尾**：确认 `validate`、`generate`、`check` 退出码与生成物一致；汇报改动文件、令牌结构与待确认项。

## 边界

- 令牌值只落 `design-tokens.json` 与生成物；`DESIGN.md` 只写意图、方向、`preset:` 锚与版式骨架决策，不写具体令牌值。
- 预设卡、知识库与外部工具只作候选来源；选定值必须经本流程归一化，不产生第二套正式标准。
- 不修改页面业务代码；不改写不属于令牌体系的组件规范；禁手改 `AUTO-GENERATED` 生成物。
- 结论先行：先给结果与验证输出，再列文件路径与未决项。
