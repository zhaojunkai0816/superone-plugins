# 知识库体检（只诊断）

> Windows 提示：文中 `python3` 命令在 Windows 上按 `python3 → python → py` 择一执行。

## 开工

- 用 TodoWrite 按阶段建清单：preflight → deterministic → semantic → report，进入置 in_progress、完成置 completed。
- 开跑先预告体检范围与语义复核预估文档数；语义复核每次执行，不作为决策点询问。
- 理解 `$ARGUMENTS`：点名目录或文档（如 `docs/domain`）就只审计该范围，未指定按全库；范围只限定审计对象，语义复核每次全量执行，不设开关，不抽样、不因成本或文档数跳过。

## 不做（转交）

只诊断不改：要把问题改掉走 `/superteam:knowledge organize`，纯增量漂移走 `/superteam:project-sync`；文档去留只标 `delete-candidate`，交人工处置。

## 阶段 0 · 预检

- 读配置：`nexusops-plugins config knowledge --format json`；缺失按内置默认，不阻塞。
- 方法论加载 `superteam:project-knowledge`：结构判定读其 `references/structure.md`，写法判定读其 `references/content.md`，六维判定读其 `references/audit.md`；Skill 工具不可用时直接 Read `${CLAUDE_PLUGIN_ROOT}/skills/project-knowledge/references/`，reference 也读不到才标「未加载方法论，按通用方法执行」，不静默冒充。
- 先确保 `.claude/reports/.gitignore` 存在（`*` 与 `!.gitignore`）。

## 阶段 1 · 确定性检查（只读）

```bash
nexusops-knowledge docs check -f json   # 结构 / 文头 / 链接
nexusops-knowledge docs drift -f json   # 保鲜
nexusops-knowledge audit --root <项目根> --format json
python3 ${CLAUDE_PLUGIN_ROOT}/scripts/prose_candidates.py --root <项目根>
```

`docs check` 只报确定性事实（目录与命名、文头与枚举、链接目标、story / spec / 状态台账、模板小节）。长块、长标题、行内代码路径、墓碑句、根 README 索引由 `prose_candidates.py` 给候选，按 `superteam:project-knowledge` 的 `references/prose-audit.md` 逐条判；候选不是违规判定，报告里要写判定结论。脚本已按 `nexusops.exemptions.ignore` 过滤，报告不重复列豁免项。

nexusops-knowledge 不可用时先装 `npm i -g @nexusops/plugins-knowledge`（Node 24+，需 ≥ 0.9.0）；装不上则确定性检查标未验，六维审计照做并在报告标注。脚本 `--exclude` 由命令从 `nexusops.knowledge.audit.exclude` 与 `freshness.exclude` 读取后传入，配置解析交 CLI。

## 阶段 2 · 六维审计

审计六维（结构、覆盖、深度、格式、保鲜、过程泄漏）按 `superteam:project-knowledge` 的 `references/audit.md`「审计六维」逐项核，判定标准与证据表以该 reference 为准，不在此复制。

- 覆盖分析扫 Controller、Facade、migration、路由、deploy、compose、MQ 与定时任务等代码信号，对照 `docs/services/` 与 `docs/flows/`；端点、字段、列字典、模块树以代码、OpenAPI、迁移脚本为准，不算文档缺口。
- 深度契约按 `references/audit.md`「知识文档深度契约」逐文档类型核。
- 六维逐项执行并留证据，禁止以「本次只查某一维」跳过其余维度；工具信号不可用时按降级方式补核并标未验，不以未做收尾。

## 阶段 3 · 语义复核（每次全量执行）

每次调用都执行，不询问、不设开关；开跑报预估文档数。用只读内置 `Explore` 子代理按每批 3 到 5 篇并行核查，范围内文档逐篇读正文加一跳引用（不抽样），避免正文淹没主会话上下文；只报矛盾、过期、双真相源、越界四类，每条返回 `path:line`、类别、证据与建议动作，`confirmed` 文档只读不写。单批失败重派一次，仍失败把那批标未验，不硬凑。

## 阶段 4 · 报告

产出 `.claude/reports/superteam/knowledge/audit-<YYYYMMDD>/`：

- `audit.md`：先 3 到 5 行人话摘要（结论、最高风险、下一步），再六维表、逐项 `file:line` 证据、验收记分卡与残留项。
- `actions.json`：分级动作表，schema 与 `/superteam:knowledge organize` 的「动作表 schema」节共用，便于后续按上次报告执行。

## 收尾

- 对用户先给结论（知识库当前状态、最该处理的三件事），再给报告路径与下一步精确命令；用户可见文本不出现脚本名与内部枚举。
- 下一步精确命令：按报告修复走 `/superteam:knowledge organize <范围>`；去留与删除由人工核对存活副本与证据后处置，本命令只标 `delete-candidate`。
- 本命令不改 docs、不删文件、不自动提交；确定性 CLI 缺失或语义复核失败的项如实标未验，不当通过。语义复核未覆盖全量范围不得收尾。

## 红线

- 六维审计与语义复核每次必跑，不设开关、不询问是否执行、不因成本或文档数跳过。
- 只读：不 Edit 或 Write `docs/`，报告只落 `.claude/reports/superteam/knowledge/`。
- 有 `confirmed` 的文档只读不覆盖。
- 方法论加载失败如实降级标注，不静默假装。
- 业务 why 代码里没有的标 `unknown` 列入「待人工补充」，不编造。
