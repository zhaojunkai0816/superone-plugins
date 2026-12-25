# project

项目管理：初始化标准项目与 AI 上下文，维护 AGENTS.md / rules / docs / MEMORY 等载体，并提供工程标准、协作契约、版本与自改进能力。

## 安装

```bash
claude plugin install project@superone-plugins --scope project
```

## 入口

| 入口 | 作用 |
| --- | --- |
| `/project:new` | 项目初始化：新项目落工程骨架并建 AI 上下文，已有项目只建上下文 |
| `/project:init` | 已有项目标准初始化：扫现状、按装配决策生成 AGENTS.md / docs / MEMORY / 机制 rules / project-workspace，装验证门禁 |
| `/project:sync` | 团队标准增量同步：memory、rules、docs、AGENTS.md、项目组件、运维脚本、退役契约与学习沉淀 |
| `/project:migrate` | 存量项目工程标准对账与迁移：补缺、版本漂移迁移、冒烟复验 |
| `/project:self-improve` | 经验沉淀与 skill 优化：基于观测台账与交付过程文件找经验、失败模式与 skill 缺口 |

## 能力

- `project-scaffold`：各技术栈版本基线、骨架、必配配置与对账。
- 协作契约：`assets/templates/collaboration-contract.md.tmpl`，项目初始化时整文件复制到 `.claude/rules/`。
- `version-management`：选装的 SemVer、提交规范与发版门禁。
- `observation` / `self-improving`：观测台账报告与学习事件沉淀。
- hooks：环境体检、提交纪律门禁；记忆保鲜与知识库治理在 `docs` 插件，worktree 协议在 `worktree` 插件。
