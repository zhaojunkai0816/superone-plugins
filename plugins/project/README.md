# project

项目管理：标准项目初始化与上下文建设、团队协作契约、技术栈脚手架与版本基线、版本规范、观测与自改进闭环。知识库治理在 `docs` 插件。

## 安装

```bash
claude plugin install project@nexusops-team-plugins --scope project
```

需先添加两个市场：`nexusops-team-plugins`（本插件所属）与 `nexusops-plugins`（依赖的通用插件）。本插件带 hook，项目级启用，不在用户级全局开。核心依赖在 `plugin.json` 的 `dependencies` 声明，随安装带入。

## 入口 command

| 入口 | 作用 |
| --- | --- |
| `/project:new` | 项目初始化：新项目落工程骨架并建 AI 上下文，已有项目只建上下文 |
| `/project:init` | 已有项目标准初始化：扫现状、按装配决策生成 AGENTS.md / docs / MEMORY / 机制 rules / project-workspace，装验证门禁 |
| `/project:sync` | 团队标准增量同步：memory、rules、docs、AGENTS.md、项目 skills/commands/agents、运维脚本、退役契约与学习沉淀 |
| `/project:migrate` | 存量项目工程标准对账与迁移：补缺、版本漂移迁移、冒烟复验 |
| `/project:self-improve` | 经验沉淀与 skill 优化：基于观测台账与交付过程文件找经验、失败模式与 skill 缺口 |

## skill

| skill | 作用 |
| --- | --- |
| `project:collaboration-contract` | 团队人机协作契约正典与项目 rules 模板：任务即契约、置信度路由、8 阶段 SOP、偏航检测 |
| `project:project-scaffold` | 项目骨架标准：部件、栈与版本基线、落骨架、冒烟、质量度量、git 门禁、对账 |
| `project:version-management` | 版本管理方法论（选装）：SemVer、提交规范、功能点变更记录、发版与版本门禁 |
| `project:observation` | 全局观测台账报告与 description 调优建议 |
| `project:self-improving` | 学习闭环：五类学习事件、落既有载体、稳定模式沉淀与效果回写 |

## agent

| agent | 作用 |
| --- | --- |
| `trigger-reviewer` | 触发链路审查：description 抢位、调用链断开、漏触发或过度触发 |

## 项目工程标准

- 新项目一步落骨架并建上下文走 `/project:new`；已有项目只建上下文走 `/project:init`；日常漂移对账走 `/project:sync`；存量项目按标准补缺与迁移走 `/project:migrate`。
- 技术栈基线、必配配置、脚手架资产在 `project:project-scaffold` 的 `references/<stack>.md` 与 `assets/`。
- 项目骨架标准、项目上下文与版本模块的约定见各 skill 与 `references/`；知识库治理见 `docs` 插件。
- 协作契约由 `project:collaboration-contract` 提供，初始化与同步时整文件复制到项目 `.claude/rules/`。

## 机制

- 提交纪律门（PreToolUse: Bash / PowerShell）与环境体检随插件启用；记忆保鲜、过期占位清理与知识库治理在 `docs` 插件。
- 对话启动做 CLI / Node 健康探测，缺失时提示「提交纪律检查空转」，不阻塞。
- 交付卡守卫与派工守卫由 `agile` 插件提供。

## 依赖

- `nexusops-plugins`（规则引擎与配置解析，Node ≥24）
- `docs` 插件（知识库建设与治理）
- `worktree` 插件（worktree 生命周期与集成协议）
- `nexusops-knowledge`（docs new / check / drift / freshness / audit）
- `nexusops-observability`（report）
- `nexusops-insight`（harness 载体卫生扫描、环境体检）

## 排障

- 入口不出现：确认项目 `.claude/settings.json` 的 `enabledPlugins` 启用了 `project`，装完重开会话。
- 规范自查标「未加载」：必载方法论所在插件没装齐，按 skill 名的插件前缀补装；补装前按通用方法执行，并把缺的 skill 列为待确认点。
- 角色报「项目未 init」：先跑 `/project:new` 实例化项目 rules；缺失期间标待确认、不凭记忆。
