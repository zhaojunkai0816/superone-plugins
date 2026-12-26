# agile

敏捷开发流：用交付卡与阶段门控把需求、设计、开发、评审、验收串成可追溯的交付链，支持大批量拆批与原生 worktree 并行。

## 安装

```bash
claude plugin install agile@superone-plugins --scope project
```

## 入口

| 入口 | 作用 |
| --- | --- |
| `/agile:director` | 一站式交付：判任务性质、选派角色、编排需求到验收全链，大批量拆批并行 |
| `/agile:design` | 需求设计：调度 product-manager 产需规，过 product-reviewer 评审后定稿 |
| `/agile:ui` | UI 设计：准备设计资产，调度 uiux-designer 产设计规格，按需评审 |
| `/agile:quick` | 小改动直做：主会话按架构 / 实现 / 测试三节点执行，不派角色 |
| `/agile:status` | 只读查交付卡进度与对账结论，给下一步命令 |

## 能力

- **17 个交付角色**：product-manager / product-reviewer、uiux-designer / uiux-reviewer、architect、java / python / go / react / vue-developer、security-developer、spec-compliance-reviewer、code-reviewer、docs-reviewer、qa-designer、auto-tester、devops-engineer。
- **skill**：`agile-delivery-flow`（阶段门控、产物落点、受影响测试集、批量拆分、UI 产物集成）、`agile-agent-protocol`（角色公共契约）、`ui-states`（Feature 级 UI 状态契约）。
- **hooks**：交付卡守卫、派工完整性守卫。
- 依赖同市场的 `project`（项目上下文与工程标准）、`docs`、`ui`（UI 专业能力）及质量/测试/审查类插件。
