# agile

敏捷开发流：17 角色交付 agent、director / design / ui / quick / status 入口、交付卡与阶段门控、需求到验收全链编排、原生 worktree 并行、Feature 级 UI 状态契约与交付守卫 hook。

## 安装

```bash
claude plugin install agile@nexusops-team-plugins --scope project
```

需先添加两个市场：`nexusops-team-plugins`（本插件所属）与 `nexusops-plugins`（依赖的通用插件）。本插件带 hook，项目级启用，不在用户级全局开。核心依赖在 `plugin.json` 的 `dependencies` 声明，随安装带入；项目工程标准与上下文由同市场 `project` 插件提供。

## 入口 command

| 入口 | 作用 |
| --- | --- |
| `/agile:director` | 一站式交付：判任务性质、选派角色、编排需求到验收全链，大批量拆批并行 |
| `/agile:design` | 需求设计：调度 product-manager 产需规，过 product-reviewer 评审后定稿 |
| `/agile:ui` | UI 设计：准备设计资产，调度 uiux-designer 产设计规格，按需评审 |
| `/agile:quick` | 小改动直做：主会话按架构 / 实现 / 测试三节点执行，不派角色 |
| `/agile:status` | 只读查交付卡进度与对账结论，给下一步命令 |

## skill

| skill | 作用 |
| --- | --- |
| `agile:agile-delivery-flow` | 敏捷交付流程：阶段门控、产物落点、受影响测试集、批量拆分与 UI 产物集成 |
| `agile:agile-agent-protocol` | 交付角色公共契约：输入输出、状态码、交接与失败处理 |
| `agile:ui-states` | Feature 级 UI 状态契约（`ui-states.json`）的字段、校验与 coverage 清单 |

## agent —— 交付角色（17）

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

## 交付链

- 需求到交付：需求基线 → 产品与设计 → 测试设计 → 开发 → 合规 / 质量评审 → 部署 → 验收 → 收尾。阶段门控与产物落点见入口命令正文。
- 交付卡落 `.claude/delivery/<时间戳>-<slug>/`；需规与契约落 `features/features.json` 与 `features/<epic>/<feature>/contract.json`。
- 大批量拆分、依赖波次、worktree 并行与最小提交见 `agile:agile-delivery-flow` 的 `references/batch-splitting.md`。
- 测试按受影响集跑，全量触发条件见 `agile:agile-delivery-flow` 的 `references/affected-test-scope.md`。
- Feature 级 UI 状态契约（`ui-states.json`）的落点、生命周期与产消分工见 `agile:agile-delivery-flow` 的 `references/ui-artifact-integration.md`。

## 机制

- 交付卡守卫（PostToolUse: Edit/Write/Bash）与派工守卫（PreToolUse: Agent）随插件启用。
- `scripts/delivery_*` 提供交付卡状态账本、确定性对账与派工 prompt 校验；手写入口见 `agile-delivery-flow`。
- 提交规范门禁、环境体检、记忆保鲜与项目工程标准由 `project` 插件提供。

## 依赖与排障

- `nexusops-plugins`（规则引擎与配置解析，Node ≥24）
- `nexusops-knowledge`（docs check）
- 入口或角色不出现：确认项目 `.claude/settings.json` 的 `enabledPlugins` 启用了 `agile`，装完重开会话。
- 规范自查标「未加载」：必载方法论所在插件没装齐，按 skill 名的插件前缀补装；补装前按通用方法执行，并把缺的 skill 列为待确认点。
- 评审或补测因质量三库缺失停止：安装 crapper / dryer / mutator 后重审；这一轮记 `SKIP(未验)`，不算 PASS。
- 交付卡结构提示：按提示改目录名、补 `INTENT.md` 文头或 `.gitignore` 行。提示不拦写盘，但不过门不提交。
- 角色报「项目未 init」：先跑 `/project:new` 实例化项目 rules；缺失期间角色标待确认、不凭记忆。

## 项目 rules

角色 agent 是项目上下文 agent：运行时读项目 `.claude/rules/` 的机制规则（门控命令、踩坑对照、协作契约）。存在则读，缺失如实标待确认、不阻塞。方法论 skill 自带通用规则，不丢。
