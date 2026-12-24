---
name: collaboration-contract
description: "用户要「写或改协作契约、定置信度路由、8 阶段协作 SOP、偏航检测、任务即契约、人机信任协议」或提到 collaboration-contract 时加载。团队人机协作契约标准：断言、置信度分流、阶段 SOP、子代理待确认点与交付前核对。"
user-invocable: true
argument-hint: "<契约任务，如：写项目协作契约 / 调置信度路由；可省略>"
---

# 团队协作契约

本 skill 是团队人机协作契约正典 Owner：任务即契约、置信度路由、8 阶段协作 SOP、子代理协作规则、偏航检测与交付前核对。完整条文和可直接落项目的模板在 `references/collaboration-contract.md`。

## 何时读

- 写或改项目 `.claude/rules/collaboration-contract.md`、审查项目协作契约、设计置信度阈值与偏航信号时读 `references/collaboration-contract.md`。
- 项目初始化与同步按该 reference 整文件复制到 `.claude/rules/`，不重打。
- 项目级 Harness 的上下文与 Rules 治理、项目 Agent 契约审查见 `better-project:project-harness`。
- 学习回写与经验沉淀的落点与固化见 `superteam:self-improving`；知识文档落点见 `superteam:project-knowledge`。

## 使用纪律

- 本 skill 只定义通用标准；项目特有阈值、角色与例外写项目 `.claude/rules/collaboration-contract.md`，不回改通用条文。
- 引用标准时写 skill 名与条目名，不凭记忆复述阈值。
- 修改通用条文前按 `superteam:self-improving` 的高风险盲审流程派 `better-project:gate-reviewer` 盲审。
