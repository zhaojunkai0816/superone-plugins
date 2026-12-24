# superteam

团队实践体系：团队协作契约与协作 SOP、敏捷交付编排、项目初始化与团队工程标准落地、知识库治理、版本与 worktree 规范、观测与自改进闭环。

## 安装

```bash
claude plugin install superteam@nexusops-team-plugins --scope project
```

需先添加两个市场：`nexusops-team-plugins`（本插件所属）与 `nexusops-plugins`（依赖的通用插件）。本插件带 hook，项目级启用，不在用户级全局开。核心依赖在 `plugin.json` 的 `dependencies` 声明，随安装带入。

## 能力域

| 域 | 内容 |
| --- | --- |
| 团队协作契约 | 人机信任协议、置信度路由、8 阶段协作 SOP、子代理协作、偏航检测与交付前核对 |
| 交付编排 | 17 角色 agent、director / design / ui / quick 入口、只读 status、交付卡与阶段门控、原生 worktree 并行 |
| 项目工程标准 | 项目初始化 / 同步 / 迁移、技术栈脚手架与版本基线、项目上下文与 Harness 约定、知识库治理 |
| 自我改进 | 观测台账报告、学习事件沉淀与 skill 优化、版本与 worktree 规范 |

## 入口 command

| 入口 | 作用 |
| --- | --- |
| `/superteam:director` | 一站式交付：判任务性质、选派角色、编排需求到验收全链，大批量拆批并行 |
| `/superteam:design` | 需求设计：调度 product-manager 产需规，过 product-reviewer 评审后定稿 |
| `/superteam:ui` | UI 设计：准备设计资产，调度 uiux-designer 产设计规格，按需评审 |
| `/superteam:quick` | 小改动直做：主会话按架构 / 实现 / 测试三节点执行，不派角色 |
| `/superteam:status` | 只读查交付卡进度与对账结论，给下一步命令 |
| `/superteam:project-new` | 项目初始化：新项目落工程骨架并建 AI 上下文，已有项目只建上下文 |
| `/superteam:project-init` | 已有项目标准初始化：扫现状、按装配决策生成 AGENTS.md / docs / MEMORY / 机制 rules / project-workspace，装验证门禁 |
| `/superteam:project-sync` | 团队标准增量同步：memory、rules、docs、AGENTS.md、项目 skills/commands/agents、运维脚本、退役契约与学习沉淀 |
| `/superteam:project-migrate` | 存量项目工程标准对账与迁移：补缺、版本漂移迁移、冒烟复验 |
| `/superteam:knowledge` | 知识库治理：audit 诊断、organize 整理、curate 生命周期 |
| `/superteam:self-improve` | 经验沉淀与 skill 优化：基于观测台账与交付过程文件找经验、失败模式与 skill 缺口 |

## skill

| skill | 作用 |
| --- | --- |
| `superteam:agile-delivery-flow` | 敏捷交付流程：阶段门控、产物落点、受影响测试集、批量拆分与 UI 产物集成 |
| `superteam:agile-agent-protocol` | 交付角色公共契约：输入输出、状态码、交接与失败处理 |
| `superteam:collaboration-contract` | 团队人机协作契约正典与项目 rules 模板：任务即契约、置信度路由、8 阶段 SOP、偏航检测 |
| `superteam:ui-states` | Feature 级 UI 状态契约（`ui-states.json`）的字段、校验与 coverage 清单 |
| `superteam:project-scaffold` | 项目骨架标准：部件、栈与版本基线、落骨架、冒烟、质量度量、git 门禁、对账 |
| `superteam:project-knowledge` | 知识库建设与整理：结构与落点、写法、保鲜审计、todo 与 memory 载体 |
| `superteam:version-management` | 版本管理方法论（选装）：SemVer、提交规范、功能点变更记录、发版与版本门禁 |
| `superteam:worktree-integration` | worktree 集成协议：派生、同步、合回、冲突解决与清理 |
| `superteam:observation` | 全局观测台账报告与 description 调优建议 |
| `superteam:self-improving` | 学习闭环：五类学习事件、落既有载体、稳定模式沉淀与效果回写 |

## agent

### 交付角色（17）

| agent | 角色 |
| --- | --- |
| `product-manager` | 产品经理：脑暴方案、写需求文档（epic / feature / story） |
| `product-reviewer` | 产品评审员：独立评审需求质量与规范 |
| `uiux-designer` | UI / 交互设计师：交互、线框、令牌、组件规格、状态契约 |
| `uiux-reviewer` | UI / UX 评审员：视觉与还原度评审、WCAG a11y 深审 |
| `architect` | 架构师：技术方案、接口契约、数据模型、技术决策 |
| `java-developer` | Java 后端开发 |
| `python-developer` | Python 后端开发 |
| `go-developer` | Go 开发 |
| `react-developer` | React 前端开发 |
| `vue-developer` | Vue 前端开发 |
| `security-developer` | 安全开发：敏感能力安全实现与漏洞修复 |
| `spec-compliance-reviewer` | 需求合规审查 |
| `code-reviewer` | 代码审查员：独立对抗性审查 |
| `docs-reviewer` | 文档与知识库审查 |
| `qa-designer` | 测试设计师：编码前测试设计、链尾验收与覆盖核对（只读） |
| `auto-tester` | 自动化测试：按覆盖率 / AC 缺口补测 |
| `devops-engineer` | DevOps：部署、健康验证、配置、回滚 |

### 知识与触发审查（3）

| agent | 作用 |
| --- | --- |
| `knowledge-auditor` | 知识库与文档面审查 |
| `knowledge-author` | 知识文档只读起草与重写 |
| `trigger-reviewer` | 触发链路审查：description 抢位、调用链断开、漏触发或过度触发 |

## 交付链

- 需求到交付：需求基线 → 产品与设计 → 测试设计 → 开发 → 合规 / 质量评审 → 部署 → 验收 → 收尾。阶段门控与产物落点见入口命令正文。
- 交付卡落 `.claude/delivery/<时间戳>-<slug>/`；需规与契约落 `features/features.json` 与 `features/<epic>/<feature>/contract.json`。
- 大批量拆分、依赖波次、worktree 并行与最小提交见 `superteam:agile-delivery-flow` 的 `references/batch-splitting.md`。
- 测试按受影响集跑，全量触发条件见 `superteam:agile-delivery-flow` 的 `references/affected-test-scope.md`。
- Feature 级 UI 状态契约（`ui-states.json`）的落点、生命周期与产消分工见 `superteam:agile-delivery-flow` 的 `references/ui-artifact-integration.md`。

## 项目工程标准

- 新项目一步落骨架并建上下文走 `/superteam:project-new`；已有项目只建上下文走 `/superteam:project-init`；日常漂移对账走 `/superteam:project-sync`；存量项目按标准补缺与迁移走 `/superteam:project-migrate`。
- 技术栈基线、必配配置、脚手架资产在 `superteam:project-scaffold` 的 `references/<stack>.md` 与 `assets/`。
- 项目骨架标准、项目上下文、知识库与版本模块的约定见各 skill 与 `references/`。

## 机制

- 提交纪律门（PreToolUse: Bash）、交付卡守卫（PostToolUse）、派工守卫（PreToolUse: Agent）随插件启用。
- 环境体检、记忆保鲜与过期占位清理在 SessionStart 静默运行。
- 对话启动做 CLI / Node 健康探测，缺失时提示「提交纪律门空转」，不阻塞。

## 依赖

- `nexusops-plugins`（规则引擎与配置解析，Node ≥24）
- `nexusops-knowledge`（docs new / check / drift / freshness / audit）
- `nexusops-observability`（report）
- `nexusops-insight`（harness 载体卫生扫描、环境体检）

## 排障

- 入口或角色不出现：确认项目 `.claude/settings.json` 的 `enabledPlugins` 启用了 `superteam`，装完重开会话。
- 规范自查标「未加载」：必载方法论所在插件没装齐，按 skill 名的插件前缀补装；补装前按通用方法执行，并把缺的 skill 列为待确认点。
- 评审或补测因质量三库缺失停止：安装 crapper / dryer / mutator 后重审；这一轮记 `SKIP(未验)`，不算 PASS。
- 交付卡结构提示：按提示改目录名、补 `INTENT.md` 文头或 `.gitignore` 行。提示不拦写盘，但不过门不提交。
- 角色报「项目未 init」：先跑 `/superteam:project-new` 实例化项目 rules；缺失期间角色标待确认、不凭记忆。

## 项目 rules

角色 agent 是项目上下文 agent：运行时读项目 `.claude/rules/` 的机制规则（门控命令、踩坑对照、协作契约）。存在则读，缺失如实标待确认、不阻塞。方法论 skill 自带通用规则，不丢。
