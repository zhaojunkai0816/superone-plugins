# update · docs 对账

> `/superteam:project-sync` 的分类对账明细。管：docs 结构与落点、知识保鲜、文头与标识符、spec 对账、过程产物与语义评审。触发：用户点名 docs / 文档；未点名全量同步时同读。
>
> 先跑 `scan.py --section docs`（README、顶层目录、`.gitkeep`）与 `--section links`（相对链接死链），机械项以脚本为准；本节判读落点、迁移、保鲜与 spec 语义项。

## 结构与内容形态

### 孤儿与目录表

- 扫 `docs/` 项目自身文档，排除 `.gitignore` 排除的第三方参考目录（如 `docs/superpowers/`、`docs/claude/`）。
- 孤儿：无引用的孤立文档 → 列清单标记。
- `docs/README.md` 目录表与知识地图缺失 → 补：按 `nexusops-knowledge docs new readme` 生成的骨架补缺失节，已存在只补缺失行，不覆盖（自动修）。

### README 职责对账

- `docs/README.md` 是唯一入口：只写定位/使用方式、目录表、知识地图、跨目录全局约定。
- 发现逐文件手抄清单、生成索引段、单目录手册、状态跟踪 → 删除或收敛到详情文件，不逐目录建 README。
- 生成索引清理：根 `docs/README.md` 或目录 README 存在 `## 索引` / `## 现有文档` 等逐文件清单段 → 展示条目后删除。

## 落点与知识结构

### gitkeep 占位对账

机械项，自动修。harness hook 在 SessionStart/Stop 已自动兜底，此处清存量：

- `docs/`、`.autotest-loop/` 下目录实际有 git 可见文件时，残留 `.gitkeep` 删除。
- 空目录、只剩空子目录、只剩被 ignore 文件、索引里有但工作区已删的文件，一律保留占位（删了目录会从 git 消失）。

### AGENTS 目录段对账

机械同步，可自动修：

- AGENTS.md「目录结构」段 ↔ `docs/` 实际结构。新增目录未登记或登记目录不存在 → 用扫到的实际结构回填，不凭记忆。
- 落点约定缺 flows 行 → 在 AGENTS.md 目录段补 flows 行。
- 缺知识库准入判据行 → 按 `superteam:project-knowledge` 补。

### 知识目录漂移与术语表

- 新出现业务知识目录（`docs/domain/`、`docs/decisions/` 等）→ 提议补齐对应知识结构，用户确认后落盘。
- `docs/domain/` 已有多篇业务文档但无 `glossary.md` → 提议建术语表：懒填充不预填，每词条一小节（定义段 + 「别这么用」清单），规约见 `superteam:project-knowledge` 结构 reference 的 domain 目录说明。

### 保鲜协议与新鲜度

已确认业务知识目录执行；协议与工具见 `superteam:project-knowledge` 的「保鲜与废弃」节：

- docs/README 知识地图死链：知识地图是目标路由图，目录按需建，**未建目录不是漂移**；只查条目指向已建目录 / 文件时的死链，不把未建目录报为问题。
- 挂保鲜协议（frontmatter `source_files`/`anchor_commit`）的文档跑 `nexusops-knowledge docs drift --format json`（项目根执行）。命中直接命中/间接影响/锚点问题/未纳管 → 提示人工复核；确认态保护，不自动改写。
- 未挂协议的知识文档 → 提示纳管（补 `source_files`/`anchor_commit`）。
- 对象轴新鲜度跑 `nexusops-knowledge freshness`（确定性）：引用源文件最后 git 提交晚于条目日期（+1 天缓冲）即 possibly_stale；gitignore 参考目录自动剔除；判据不可得如实标 unknown 不猜。命中提示人工复核，不自动改写。

### 命名与目录迁移

提议级，用户确认后执行：

- ADR 序号制：`docs/decisions/adr-<序号>-*.md` → 改 `adr-YYYYMMDD-<slug>.md`（日期取文头决策日，缺则取 git 首次提交日），同步标题序号与互链。
- topic 缺日期前缀：`docs/topics/*.md` → 改 `YYYYMMDD-<slug>.md`（日期取 frontmatter `confirmed`/`date`，缺则取 git 首次提交日），同步 `name` 与引用链接。
- `design/` 退役迁移：机制/子系统详设 → `docs/architecture/<子系统>/<主题>.md`；前端呈现物 → `docs/ui/`；数字/序号前缀文件名改内容语义命名；清空后删目录，AGENTS.md 目录段与 docs/README 目录表同步。
- `ops/`、`infrastructure/` 退役迁移：拓扑/中间件/发布机制设计 → `docs/architecture/`；操作步骤 → `docs/sop/<流程>.md`；选型理由 → `docs/decisions/`；配置键/默认值表 → 删除读源；故障记录 → `docs/troubleshooting/`；清空后删目录并同步索引。
- 执行清单误放：知识目录里的任务清单/开发顺序/排期文档 → 有对应交付卡的迁卡内 `TODO.md`，无卡迁 `.claude/todo/<YYYYMMDD>-<slug>.md`，对应链接同步移除。

### 派生镜像瘦身

提议级：

- `docs/services/` 与存量 `docs/data-model/` 出现字段表/端点清单/错误码对照/列字典 → 保留行为语义、对外承诺、数据架构决策，删除可推导清单；清单直接读代码/DDL/OpenAPI，不生成替代文档。
- 存量 `docs/data-model/`：数据架构设计并入 `architecture/<子系统>/`，字段字典/DDL 读模型代码与迁移脚本，清空后删目录。
- `services/` 承诺与清单分离：模块/类落点清单或新旧仓映射 → 模块边界迁 `docs/architecture/` 或 `.claude/rules/`，新旧映射迁重构工作空间/ADR；目录只保留行为语义与对外承诺。

### 旧版落点索引迁移

- `docs/ainmm-docs-contents.md` 或 `.claude/rules/docs-convention.md` 存在 → 核对 AGENTS.md 目录段补丁在位（缺行按 `superteam:project-knowledge` 补），然后删除旧文件。落点约定真相源唯一化为 AGENTS.md。确认后执行。

### SOP 形成与保鲜

存在 `docs/sop/` 或 `docs/troubleshooting/` 时：

- `last_verified` 超期且相关工具/版本已变 → 提示复核。
- 同根因案例第 2 次复现且无 SOP → 提议形成 SOP（判据见 `superteam:project-knowledge` 的 SOP 形成节）。
- SOP 步骤与脚本双写 → 提议瘦身为脚本入口 + 确认点。
- 流程消失或被脚本/skill 完全接管 → 提示删除或并入。

## 子项目 README 对账

- 「开发规范 / 详见」段指向已退役载体（如 `CLAUDE.md`）、旧 skill 名、旧组件库名 → 列清单改现行载体；相对链接按子包根解析，指向不存在的文件即断链。
- 版本与栈对账：README 的环境要求/技术栈版本 ↔ `package.json` / 锁文件 / 构建文件 / `project-workspace` 命令基线行。如 README 写 Node 18 但锁文件已是 24 → 改现状，不保留过期下限。

## 保鲜与复盘对账

### 结构合规

- 规范外顶层自造目录/错位文件/非规范命名 → 列迁移清单提议归拢进规范目录（大范围整理交 `/superteam:knowledge organize`），确认后迁移；不沿用自造结构做增量治理。

### 文头元数据

建议级，只提示不拦：

- 三键信封缺失或不完整 → 提示补：`name`/`description`/`metadata`；`description` 只写一句话简介，不重复 name / 文件名 / 标题前缀；知识文档 `metadata` 按类型带 `type`/`status`/`originSessionId`/`confirmed`；`sop/` 另必填 `owner` 与 `last_verified`；状态用固定英文枚举。对象是 `docs/` 知识文档；根 `docs/README.md` 与目录 README 是导航载体，不写文头。
- 通用字段「可选但推荐」，ADR 决策人 / sop 负责人必填，判据见 `superteam:project-knowledge` 的文头元数据节；同一字段 frontmatter 与 blockquote 两处重复 → 提示去重。
- 来源/关联指向 `.claude/specs/`、`.claude/todo/`、`.claude/plans/` 等 gitignore 过程产物 → 提示改指 ADR / `docs/` 长期文档（clone 后不可见即死链）。
- `状态: deprecated` 仍被目录表/知识地图或别的文档当有效引用 → 提示复核（改废弃指针 / 移出目录表 / 人工确认删除），不自动删。
- `docs/flows/*.md` 为 `draft` 设计稿或 `active` 缺 `confirmed` 日期 → 提示补按码校准日期。

### 墓碑句清理

真相源是项目 AGENTS.md「上下文保鲜」段；先跑候选定位初筛（判据见 `superteam:project-knowledge` 的 `references/prose-audit.md`）：

```bash
python3 ${CLAUDE_PLUGIN_ROOT}/scripts/prose_candidates.py --root <项目根>
```

- living 文档（AGENTS.md / docs/ / README / rules）出现描述本仓内部机制增删 / 迁移的演进史注记 → 删句或改写为现状。
- 判据：删掉该句后文档仍完整描述现状 → 它是墓碑，直接删。合法历史只进 git / `docs/decisions/` ADR / docs 文末状态段。
- 豁免：ADR 记录裁定取代关系、状态节历史记录、README 来源节归属、外部世界弃用知识。
- 「已废弃/已迁移/deprecated」宽词命中 → 逐条自查再删留，不全删。

## 过程产物与语义评审

### 文件名与报告落点

- 文件名带日期标签 → 按内容语义改名；`decisions/` 的 `adr-YYYYMMDD-<slug>.md`、`review/` 带日期评审快照是规则例外。
- `docs/` 出现评估/审计/跑批归档等结论性报告 → 提醒迁 `.claude/reports/<插件>/`；`docs/review/` 只收带日期与状态的设计评审快照。
- 旧脚手架空目录：`.claude/scripts/` 只剩 `.keep`、`.claude/agent-memory/` 等 → 列清单确认删除；项目脚本统一根 `scripts/`，memory 统一 `.claude/memory/`。

### 过程产物载体

机械项，用户确认后执行：

- `.claude/todo/` 文件非 `<YYYYMMDD>-<slug>.md`（日期在前）→ 提议改名；已完成/过期的会话 todo → 提示删；仍有后续动作的并入对应交付卡 `TODO.md`。
- `.claude/specs/<specId>/pending.md` 旧形态 → 有对应交付卡的读入并入 `.claude/delivery/<id>/DECISIONS.md` 后删除；无对应卡的旧文件保持原样，不新建。
- `.claude/specs/decisions.md`（旧小写名）→ 条目并入对应交付卡 `DECISIONS.md`（同一任务只留一处），同步正文引用；无对应卡不改名、不新建。
- `.claude/specs/<specId>/TASKS.md` 有对应交付卡 → 迁入卡内并同步引用；卡内旧小写 `tasks.md` → 改名 `TASKS.md`。
- `.claude/specs/<specId>/` 其余旧小写固定名（`test-design.md`/`spec.md`/`plan.md`/`ui-design.md`）→ 同目录改名大写，同步引用；`ui-states.json`/`ac-examples.json` 是数据文件不改。
- `.claude/specs/DECISIONS.md` 与卡内 `DECISIONS.md` 的历史「待你确认」未决条目 → 汇总提给用户，不自动删；已拍板未折进归属载体 → 提示核对。
- 根 `TODO.md` 存在 → 提议迁入对应交付卡 `TODO.md`（无卡迁 `.claude/todo/`）后删除，清 AGENTS.md 目录段引用。

### decisions 边界

`docs/decisions/` 只收写得出背景 + 被否备选的已拍板裁定。误放项列清单提议迁移：

- 任务清单/开发计划 → 交付卡 `TODO.md` 或 `.claude/todo/`；不建根 `TODO.md`。
- 状态跟踪 → 删或折进结论。
- 业务规则 → `docs/domain/`。

### 语义评审

每次执行，不设开关。三层分工：结构检查（`docs check`）管「写得对不对」，漂移检测（`docs drift`）管「素材变没变」，语义评审管「说法自相矛盾/与裁定相反」。只对变更文档做，只列清单不自动改：

- 取变更集：`git diff --name-only HEAD -- docs/` 合并未跟踪新文档（`git ls-files --others --exclude-standard -- docs/`）；用户点名路径以点名为准。
- 每篇变更文档读正文 + frontmatter，再 Grep 引用它的文档与被它引用的 ADR/rules。只读一跳，不递归。
- 只报四类，每条给 `file:line` + 证据 + 建议动作：矛盾（结论与引用的 ADR/rules 相反）、过期（`source_files` 已变未同步 / `confirmed` 早于 `anchor_commit`）、双真相源（同一事实两处定义且未互引）、越界（docs 定义编码规则或需求 ID，真相源应在 rules/requirements）。
- 用户确认后按归口载体落盘（规则进 rules、裁定进 ADR、需求进 requirements）；判不准标 `unknown`，不硬凑。
- 不评代码正确性，不替代 `docs check` / `docs drift`，不做多跳引用遍历。
