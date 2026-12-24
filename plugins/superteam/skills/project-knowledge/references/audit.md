# 知识库保鲜与深度审计

知识库审计分两层：确定性信号管「有没有、规不规范」，语义复核管「够不够深、说法对不对」，两层各管一段、不互相替代。体检范围是结构、覆盖、深度、格式、保鲜、过程泄漏六维；判断文档是否过期看自身年龄轴与引用对象轴，是否达标看深度契约；产出按 P0/P1/P2 分级排序，给可执行的验收记分卡。只诊断不改文档的入口是 `/superteam:knowledge audit`。

## 原则

- 确定性优先：机器能判的用确定性检查，模型只解释与判断语义。
- 深度按文档类型：各类型有各自必含内容，不用一套标准套所有文档。
- 确认态保护：带 `confirmed` 的文档只给 diff，禁止直接覆盖。
- 不自动删：过期、重复、无主文档标 `delete-candidate`，由人工核对存活副本与证据后处置。

## 保鲜与废弃

### 过期与废弃

过期即删，取代才标废。过时知识文档默认直接删（git 兜底）；被取代且仍有存活引用的，文头状态改 `deprecated` 并注明取代者，到期复核后删除。删除动作不自动执行，由人工核对存活副本与证据后决定。

### 漂移与新鲜度

协议挂载文档跑 `nexusops-knowledge docs drift`，读 `source_files` 与 `anchor_commit` 做两级比对（直接命中加引用波及弱信号）。用 `--exclude` 跳过 vendor 快照与第三方资料目录，项目级默认排除配 `project.yaml` 的 `nexusops.knowledge.freshness.exclude`。

无协议文档与 `.claude/memory/` 的对象轴新鲜度跑 `nexusops-knowledge freshness`：源文件最后 git 提交晚于条目日期（默认加 1 天缓冲）判 `possibly_stale`；判据不可得（未跟踪、无日期锚点、未检出关联源）如实 `unknown`，不猜。源文件新鲜度只认 git 提交时间，mtime 禁用（clone 场景全量假阳性）；gitignore 忽略项自动剔除，memory 显式纳入例外。

### 对账与固化

派生镜像直接删，字段表、端点清单、列字典、依赖树这类可推导内容删掉读源。时效对账在项目上下文对账时执行，一并提示这些偏差：知识地图与实际目录不一致、协议挂载文档 `confirmed` 久远、无协议文档与 memory 的对象轴未纳管、文头元数据缺失或不完整、`deprecated` 仍被当有效引用、flow 缺 `confirmed` 日期或仍是 `draft`。

某类知识被引用或踩坑 ≥3 次，提示固化进 rules 红线或 AGENTS.md 约定，走 self-improving 固化流程；AGENTS.md 里展开过长的知识下沉 docs、留一行链接。

## 各类型深度契约

「够深」不是行数，是该类型必须回答的问题都回答了，且结构性断言带证据。低于契约记 thin，进入重写或补全。

- `architecture/` 必含上下文与边界、L1/L2 视图、关键决策与取舍、失败模式、部署与拓扑、证据模型；只有分层图加口号、无证据、无失败路径算不合格。
- `flows/` 必含触发与前置条件、带 `file:line` 的步骤时序、状态流转、异常与补偿、可观测点；只画正常路径、无异常分支算不合格。
- `services/` 必含职责边界、契约语义（错误语义、幂等、兼容承诺）、依赖与所有权、限流与 SLA；出现端点、字段或错误码清单，或模块与类落点清单，或缺行为语义与对外承诺算不合格。
- `domain/` 必含术语消歧表、带编号的业务不变式、状态机、规则与 why、反例；只有名词解释或 why 凭代码臆断算不合格。
- `sop/` 必含前置条件、步骤（命令加确认点）、完成判据、异常与回退、`owner` 与 `last_verified`；只有步骤列表、超期未复核或步骤与脚本双写算不合格。
- `troubleshooting/` 必含环境与版本、现象、脱敏原文的原始错误、根因、处理、复验；只有结论无原始错误、无复验，或同根因第 2 次复现仍未抽 SOP 算不合格。
- `ui/` 必含页面与路由、交互流程、loading/empty/error 状态、组件与视觉令牌、a11y；只有截图或线框算不合格。
- 根 `docs/README.md` 必含知识库怎么用、目录表、知识地图、跨目录约定；逐文件枚举、状态跟踪、单目录规范算不合格。
- `decisions/` 必含背景、备选与否决理由、结论、后果与兼容原因；只有结论或记录任务计划算不合格。

数据架构的 ER、约束、索引推导按 `architecture/` 契约核，字段与列结构、DDL 以模型代码或迁移脚本为唯一真相源。业务 why 代码里没有就标 `unknown` 并列入「待人工补充」，不编造；「代码上是什么」必须有 `file:line` 或链接证据。`glossary.md` 是词条清单不是结构化知识文档，不做深度契约。

## 审计六维

`/superteam:knowledge audit` 与 `/superteam:knowledge organize` 的验收基准。确定性信号用 `nexusops-knowledge docs check`、`nexusops-knowledge docs drift` 与 `nexusops-knowledge audit`；语义复核由子代理读正文加一跳引用。逐维看：

- 结构：规范目录、命名与落位是否合规，自造目录、错位文件、spec 镜像、ADR 命名是否规范；索引按逐文件清单维护时查孤儿与无入口，目录路由（文件用 `rg` 检索）时查目录可达与可检索性，不把无入链当孤儿；确定性证据 `docs check` 与 [structure.md](structure.md)。
- 覆盖：模块、服务、表、域、链路、UI、操作流程、故障案例是否有对应文档，分 covered、thin、missing；靠代码扫描与目标计划。
- 深度：逐项核各类型深度契约；确定性证据取 `nexusops-knowledge audit`，语义复核补判读。
- 格式：frontmatter schema（入口 `docs/README.md` 与目录 README 免）、保鲜字段、状态枚举、相对链接、docs/README 目录表与知识地图、正文结构；按职责判链接方向：主子与边界引用合法，对等 peer 双向、多向环与 reference 回指各记一条；同一文档同一行重复链接、自指链接、装饰性点名、末尾重复参考清单各记一条；表达语义按操作手册文体复核（加粗锚点、符号二元判定、破折号不焊接、表格单格、列表拆并），只记影响阅读与执行的。长块、长标题、行内代码路径、墓碑句、根 README 索引按 `prose-audit.md` 逐类判，候选由该文件给的脚本定位。确定性证据 `docs check` 与 `nexusops-knowledge audit`。
- 保鲜：`source_files` 与 `anchor_commit` 缺失或过期、`confirmed` 久远且代码大改、未纳管；确定性证据 `nexusops-knowledge docs drift`。
- 过程泄漏：`.claude/specs|todo|plans|reports` 引用、本机绝对路径、墓碑句；确定性证据 `nexusops-knowledge audit` 与 `docs check`。

## 整理动作

- `normalize-header`：规范化 frontmatter、保鲜字段、链接与 docs/README 目录表知识地图；全量执行，`confirmed` 文档只给 diff。
- `replace-process-ref`：把过程产物引用改为长期载体（ADR 或 docs），或就地蒸馏结论；过程产物结论已由长期载体接管时删引用，否则先蒸馏。
- `move`：错位文档归位，用 `git mv` 保历史，同批修相对链接。
- `merge` 或 `split`：重复合并、超大拆分；保留信息全的一份，拆分后 README 总览加每域一文件。
- `generate`：覆盖缺口补不可推导的知识；用 `docs new <type>` 建骨架再填，派生清单不生成，业务 why 留白待人工。
- `rewrite` 或 `expand`：thin 或占位文档重写、补节；子代理按域加载方法论，证据回源。
- `delete-candidate`：过期、重复、无主文档；本命令不删，人工核对存活副本与证据后处置。

整理完成后重跑审计六维复核，不达标只对剩余缺口再迭代（默认最多 2 轮），仍不达标如实列残留，不硬凑。
