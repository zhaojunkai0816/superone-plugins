# 知识库整理（到规范态）

> Windows 提示：文中 `python3` 命令在 Windows 上按 `python3 → python → py` 择一执行。

## 开工

- 用 TodoWrite 按阶段建清单：preflight → audit → confirm → normalize → regroup → deepen → verify → iterate → report，进入置 in_progress、完成置 completed。
- 开跑先预告决策点：整理范围、写不写配置、删除与合并项；重操作先报预估子代理数与批次。
- 理解 `$ARGUMENTS`：默认走全流程（审计 → 一次确认 → 全量整理 → 复核 → 不达标迭代，最多 `refactor.max_rounds` 轮，默认 2）；说「先看报告 / 只审计」只出诊断与动作表不改 docs；说「按上次报告执行」或给报告目录时读该报告的 `actions.json` 执行；说「只写配置」只把 `nexusops.knowledge` 片段写入项目 `project.yaml` 并确认；点名 `generate|modify|append|rewrite` 与目标走「单文档模式」；明说「不用问、全做」跳过确认按全部执行。
- 报告与动作表落 `.claude/reports/superteam/knowledge/`；先确保 `.claude/reports/.gitignore` 存在（`*` 与 `!.gitignore`）。

## 不做（转交）

只把 `docs/` 整理到规范态：生命周期去留交 `/superteam:knowledge curate`，纯机械漂移与整体结构对账交 `/superteam:project-sync`；删除与归档只标 `delete-candidate`，交人工核对存活副本后处置；根 `README.md` 与 `AGENTS.md` 门面正文不整篇重写，只机械同步目录行。

## 阶段 0 · 预检

- 读配置：`nexusops-plugins config knowledge --format json`（schema 见项目根 `project.example.yaml`）。缺失按内置默认（全库整理），不阻塞；`enabled: false` 提示但允许手动跑。
- `git status` 检查工作区，不干净时建议先提交或开分支，重构要可回滚。
- 方法论在单一 skill `superteam:project-knowledge`，references 分结构、内容、审计三份，按阶段读对应文件；Skill 工具不可用时直接 Read `${CLAUDE_PLUGIN_ROOT}/skills/project-knowledge/references/`（`${CLAUDE_PLUGIN_ROOT}` 不可用时 Glob 定位 `**/superteam/skills/project-knowledge/references/*.md`），仍读不到则该域降级为代码证据并在报告标「低置信 / 未加载方法论」，不静默假装。
- 续跑检测：目标报告目录已有 `audit.md` 与 `actions.json` 时，先重跑审计按现状重算未达标项，再问继续还是重来。重来从审计重出，继续只做仍未达标的动作，不重复写盘。

## 阶段 1 · 审计（只读）

确定性检查复用团队 CLI，不重造：

```bash
nexusops-knowledge docs check -f json   # 结构/文头/链接/墓碑
nexusops-knowledge docs drift -f json   # 保鲜
nexusops-knowledge audit --root <项目根> --format json
```

nexusops-knowledge 不可用时按团队 CLI 分发安装（需 ≥ 0.1.0，含 `docs` 与 `audit` 命令）。脚本的 `--exclude` 由命令从 `nexusops.knowledge.audit.exclude` 与 `freshness.exclude` 读取后传入，配置解析交 CLI。

- 审计六维（结构、覆盖、深度、格式、保鲜、过程泄漏）按 `superteam:project-knowledge` 的 `references/audit.md`「审计六维」逐项核，判定标准与证据表以该 reference 为准。格式基线：标题不跳级、引用可解析；块长、括号、小节长度按语感判，机检只定位计数；过程产物指 `.claude/specs|todo|plans|reports`。
- 覆盖分析扫 Controller、Facade、migration、路由、deploy、compose、MQ 与定时任务等代码信号，对照 `docs/services/` 契约语义与 `docs/flows/`；端点、字段、列字典、模块树以代码、OpenAPI、迁移脚本为准，不算文档缺口。
- 语义评审每次全量执行，不设开关，跑前报预估量；逐篇读正文加一跳引用，不抽样，只报矛盾、过期、双真相源、越界四类，`confirmed` 文档只给 diff。

产出 `.claude/reports/superteam/knowledge/audit-<YYYYMMDD>/`：

- `audit.md`：六维摘要、逐项 `file:line` 证据与评分。
- `actions.json`：动作表，schema 见下，与 `/superteam:knowledge audit` 共用。
- 配置缺失时附可粘贴的 `nexusops.knowledge` 片段。

### 动作表 schema（`actions.json`）

```json
{
  "version": 1,
  "generated_at": "<ISO>",
  "repo_root": "<abs>",
  "summary": {"total": 0, "by_severity": {}, "by_action": {}},
  "actions": [
    {
      "id": "K-001",
      "action": "normalize-header|replace-process-ref|move|merge|split|generate|rewrite|expand|delete-candidate",
      "target": "docs/domain/<domain>.md",
      "doc_type": "domain",
      "severity": "P0|P1|P2",
      "reason": "一句话",
      "evidence": ["file:line 或命令输出摘要"],
      "route": "architecture:architecture",
      "confirmed": false,
      "depends_on": [],
      "verification": "docs check 零命中 / 深度契约逐项核"
    }
  ]
}
```

## 阶段 2 · 一次确认

汇总 P0/P1/P2 数量、按目录分布、预计子代理数与批次、是否写配置，用 AskUserQuestion 一次问范围：全部整理（推荐）、仅 P0、选目录、先看报告。用户明说「不用问了，全做」时按全部执行。确认门回答范围、写配置、删除与合并项；范围外确认不做的动作跳过。

## 阶段 3 · 格式规范化

对 `docs/` 下知识文档统一格式；文头键、blockquote 用法、相对链接与正文结构的细则读 `superteam:project-knowledge` 的 `references/content.md`「文头元数据」与「写法细则」，按 `nexusops-knowledge docs new` 的生成骨架填充。

- 入口 README（`docs/README.md` 与目录 README）是导航载体，不写 frontmatter；`docs/README.md` 维护目录表、知识地图与跨目录约定，不逐目录建 README。
- 正文排版按「拆小节 → 拆子列表 → 拆段落」拆分；嵌套全角括号能改写就改写，不为过检硬拆。块长、括号、标题字数按语感判，机检只定位计数。
- 找具体文件用 `rg` 搜文件名或 frontmatter，不维护生成索引。
- `confirmed` 文档同样只给 unified diff，逐篇批准后落盘并刷新 `confirmed` 与 `anchor_commit`。

## 阶段 4 · 分组归位

类型清单与落位、存量迁移细则读 `superteam:project-knowledge` 的 `references/structure.md`「落位」与「存量迁移」，拆分阈值读 `references/content.md`「拆分阈值」。命令侧只执行：

- 错位文档归位：执行计划与任务清单 → 交付卡 `TODO.md` 或 `.claude/todo/`；前端呈现 → `ui/`；机制详设 → `architecture/<子系统>/`。
- `data-model/` 的数据架构（ER、约束、索引推导、取舍）并入 `architecture/<子系统>/`；字段字典与 DDL 直接读代码或迁移脚本，不迁清单，清空后删目录；新产出同样落 `architecture/`，不重建独立目录。
- 重复或语义重叠文档合并，保留信息全的一份，另一份加指向；单文件 >500 行或单目录 >10 文件按「总览 + 每域一文件」拆分。
- 缺失目录或主题文档生成；派生清单（端点、字段、列、依赖）不生成文档，直接读代码、DDL、OpenAPI；自造顶层目录归拢进规范目录。
- 移动用 `git mv` 保历史，移动后同批修正文内相对链接。

## 阶段 5 · 深度补全（子代理直派）

按文档域分组，每批最多 `refactor.batch_size`（默认 3）个 `superteam:knowledge-author` 只读子代理并行（工具层禁写、预加载 `superteam:project-knowledge`，不裸派全权限 `general-purpose`）。不派外部编排角色 agent，域方法论由子代理按路由表加载。

派发 `superteam:knowledge-author` 时的输入载荷：

```text
target: <path>
doc_type: <type>
route: <route skill，无则留空>
confirmed: <true|false>
notes: <nexusops.knowledge.notes 列表，无则留空>
evidence: <代码路径 / ADR / 需求>
findings: <审计发现>
```

主会话按返回的 `status`、`mode` 与产物统一落盘（`confirmed=true` 仅应用审过后的 diff），把 `suggested_source_files` 与 `unknowns` 回填文档与报告；每批落盘后跑 `docs check` 与 `docs drift`，回归即修。业务 why 代码里没有的标 `unknown` 并列入报告「待人工补充」，不编造。

### 子代理路由表

| 文档域 | 域方法论（含可选增强） | 证据来源 |
| --- | --- | --- |
| `architecture/**`、`flows/**` | `architecture:architecture` | 代码、ADR、需求 |
| `services/**` | `superteam:project-knowledge` + 架构方法论 | Controller/Facade、OpenAPI、代码 |
| `domain/**` | `superteam:project-knowledge` + 架构证据模型 | 枚举/状态机、需求、ADR |
| `sop/**`、`troubleshooting/**` | `devops:docker` / `superteam:project-scaffold` | deploy/compose、脚本、CI、故障现场 |
| `ui/**` | `ui:ui` | 路由/页面/组件、截图 |
| `decisions/**` | `superteam:project-knowledge` ADR 节 + 架构法 | git 历史、代码、既有 ADR |

- 路由增强：`architecture` 与 `flows` 画图加 `diagramming:diagramming`；`services`、`domain`、`decisions` 在 `architecture:architecture` 可用时加其边界与证据模型（`services` 只产契约语义，不抄端点与字段清单）；`ui` 深查设计系统加 `ui-ux-pro-max:design-system`。

## 阶段 6 · 复核与迭代

阶段收口三态：通过进入收尾；单项动作失败记原因继续其余，不中断；范围外或用户确认不做的动作跳过并在报告记原因。

跑验收记分卡。未达标且轮次 < `refactor.max_rounds` 时只针对剩余缺口再走一次阶段 4 与阶段 5（缺口清单为重新审计后仍未达标的项）；仍不达标则如实列残留项与原因，不硬凑。

收尾同步只做机械对账，不重写正文：`AGENTS.md` 的「目录结构」段在移动改变顶层结构时对账；`docs/README.md` 知识地图与实际目录保持一致；根 `README.md` 在仓库组成变化时只同步「仓库里有什么」一行；根 `CLAUDE.md` 存在时合并退役转交 `/superteam:project-sync`（口径见 `${CLAUDE_PLUGIN_ROOT}/references/sync/update-project-map.md`），本命令只在报告列出，不删除。

### 验收记分卡

| 维度 | 通过标准 |
| --- | --- |
| 格式 | `docs check` 零 ERROR；文头与排版合规 |
| 分组 | 目录规范、无错位重复、超大已拆、主题齐 |
| 深度 | 满足深度契约，`depth_score` ≥ 阈值 |
| 保鲜 | 纳管文档字段齐，`docs drift` 无遗漏 |
| 过程泄漏 | 零过程产物引用、零绝对路径、零墓碑句 |
| 目录 | `docs/README` 目录表与知识地图一致 |
| 规范 | `docs check` 零 ERROR，WARN 均复核记理由 |

- 验收明细：入口 README 免文头；标题不跳级、引用可解析；块长按 500 字提醒线复核，不设硬门；`depth_score` 阈值取 `audit.depth_threshold`（默认 0.7）；`docs drift` 例外须在报告注明。

## 收尾

- 报告落 `.claude/reports/superteam/knowledge/refactor-<YYYYMMDD>.md`：改了什么、验收记分卡、残留项、下一步精确命令，附本轮动作摘要（执行数、失败项与原因、跳过项）。
- 对用户先说结论（整理到什么程度、主要改了什么），再给报告路径与记分卡，最后列残留项与下一步精确命令；用户可见文本不出现脚本名与内部枚举，报告文件里可保留。
- 删除与归档不在本命令执行，标 `delete-candidate` 交人工；改动不自动提交，提示在分支上 review 后提交。

## 配置

配置在 `project.yaml` 的 `nexusops.knowledge` 段，命令读取 `enabled`、`notes`、`documents`、`index`、`freshness.exclude`、`audit.exclude`、`audit.depth_threshold`、`refactor.max_rounds`、`refactor.batch_size`。字段语义与默认值以项目根 `project.example.yaml` 为真相源，本命令只解释消费方式；无配置按内置默认，不阻塞。全流程确认时可选写入 `enabled: true` 与 `index.root_mode: directories`。改配置后需重新触发整理才生效。

## 单文档模式（generate / modify / append / rewrite）

- `generate` 产新知识页草稿，只写不可推导的语义、决策与规则，派生清单不生成，落点按既有轴；`modify` 局部修订，`append` 追加节，`rewrite` 整页重写。
- 目标有 `confirmed` 时降级为修订建议模式，只产 diff 不直接写盘；无 `confirmed` 可直接写。
- 写法对照 `superteam:project-knowledge`：文头元数据、断言带 `file:line`、结构配 mermaid、未知显式标注；用户提供的外部参考作输入，引用结论时标来源，不整篇搬运。

## 红线

- 有 `confirmed` 的文档禁直接覆盖，propose diff 是唯一通路。
- 方法论加载失败要显式降级并标注「低置信 / 未加载方法论」，跨插件 skill 不可用时用代码证据兜底。
- AI 起草、尚未人工确认的知识文档标「AI 初稿待人工确认」（知识文档用 `metadata.status`）；业务规则语义不凭代码臆断，留白人工补。
- 架构内容禁绕过 `architecture:architecture` 裸写：无证据模型（`state`、`confidence`、`sourceRefs`）、无 L1/L2 视图、图只在回复里 = 不合格。
- 过程态不进 `docs/`；引用项目内文件一律相对链接，禁绝对路径；入口 README 不写 frontmatter；根 `README.md` 是项目门面、`AGENTS.md` 是地图，只同步目录行，禁整篇重写成指针索引。
- 删除与归档不执行（交人工核对存活副本与证据）；移动用 `git mv`；不自动提交。
