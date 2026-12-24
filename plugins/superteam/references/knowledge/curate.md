# 文档生命周期治理（GC）

## 开工

- 用 TodoWrite 按阶段建清单：preflight → scan → classify → confirm → apply → verify，进入置 in_progress、完成置 completed。
- 默认只出方案（dry-run）：真相层（ADR、需求、规则）逐项确认，缓存层（topics、backlog、memory、todo）可分批但每项带证据；过程产物先蒸馏后删除。
- 理解 `$ARGUMENTS`：点名载体（如「只清 memory」「先看 ADR」）就只扫这些，没说按全量；说「直接删 / 执行」也先过确认门；点名年龄阈值才用，没说按脚本默认年龄；语义核对每次全量执行，不设开关；范围说不清用 AskUserQuestion 问一次。
- 开跑先预告决策点：删除与合并项、真相层逐项、是否写盘；收尾给下一步精确命令。

## 不做（转交）

只做生命周期动作，不顺手改语义：漂移条目交 `/superteam:project-sync`，整体结构收敛交 `/superteam:project-sync` 的 docs 结构对账，项目级 Harness 质量审查交 `better-project:project-harness`，新增或改写内容交 `/superteam:knowledge organize`。

## 清理策略（按载体半衰期）

| 载体 | 保留判据 | 清理动作 |
| --- | --- | --- |
| `docs/decisions/` ADR | 仍约束现状；被完整取代或机制不存在才删 | 族谱合并 / 降级 / 删除 |
| `docs/topics/` | 有独有增量，或仍服务现状 | 归位 / 精简 / 删除 |
| `docs/backlog/` | 未否决且仍有价值 | 消费即销账；超期复评 |
| `.claude/memory/` | 活跃 pending 或未沉淀 | 已解决或已沉淀则删并同步索引 |
| `.claude/todo/`、`.claude/plans/` | 仍有未完成项 | 完成则先蒸馏，再删 |
| rules、AGENTS、根与模块 README | 永远保留 | 只精简或改写，不删 |

核心区分：

- 真相层不设 TTL：ADR、存活需求、domain、活债不能因为旧了就删。
- 缓存层按完成度或 TTL 清：topics、backlog、memory、todo。
- 过程产物先蒸馏后删：`.claude/todo/`、`.claude/plans/`、`.claude/specs/` 通常 gitignore，git 不兜底，先落决策进 ADR、未决进 TODO 或 backlog、经验进 memory 或 rules，再删。

四问决策树，每条逐问核：

1. 还是真的吗？对着代码、链接、命令、版本核对，不凭文档自证。
2. 只有这一份吗？是否已被 ADR、rules、模块 README 或代码覆盖；重复删副本，不删唯一副本。
3. 该归谁？跨模块真相进根 `docs/`，单模块内部进模块 README，行为约束进 `.claude/rules/`，为什么进 ADR，会话经验进 memory，执行进 todo 或 ledger。
4. 还活着吗？看 status、是否被 supersede、完成度、TTL、引用是否有效。

处置只有五种：keep、relocate、distill、delete、archive（git）。

信号分级：强信号（ADR 被完整取代、todo 全部完成、功能已不存在、内容完全重复于更权威载体）可删；中信号（零活跃引用、超过 TTL、实现的 feature 已移除）只提议、人确认；弱信号（文件旧、行数大、看起来没人用）永不单独作为删除依据。孤儿不等于过期，troubleshooting 或 topic 可能零引用但正是需要时查的那一篇。

## 步骤

### 预检（不阻塞）

```bash
nexusops-knowledge docs check
nexusops-knowledge docs drift --report-unmanaged
git status --short
```

人工核对 AI 上下文载体（`AGENTS.md`、`docs/`、`MEMORY.md`）现状。CLI 缺失给安装命令 `npm i -g @nexusops/plugins-knowledge`（Node 24+），装不上则确定性扫描标未验，只做人工分类并在报告标注。用 `git status` 与 `git ls-files` 判断目标是 tracked 还是 gitignored，决定删除有 git 兜底还是必须先蒸馏。

### 确定性扫描

```bash
nexusops-knowledge scan --format json --only <carriers> --older-than <days>
```

nexusops-knowledge 不可用时先装（需 ≥ 0.1.0，含 `scan` 命令）。脚本只读，输出每个条目的 `action`（keep、review、merge、distill、delete、blocked）与 `reason`，证据字段含 status、inbound_refs、age_days、checkboxes、tracked、stale_refs。事实以脚本为准，不手算引用数、年龄与勾选数，脚本缺失或失败如实报，不回退猜测。

### 分类与取证

- 强信号条目核对存活指针后进入待确认。
- `review` 条目 Read 正文并按四问决策树核。语义核对每次全量执行，不设开关：对 topics、backlog 做一跳引用对照（被引方、引用方、ADR、rules），不递归、不评代码正确性。
- 每条给 `path`、证据、建议动作与 `survivor`（事实去哪儿了，删除项必填）。

### 确认

用 AskUserQuestion 分批，单次最多 4 题，超了分多次连续问；真相层逐项，缓存层可批量但每项仍列出。默认只出方案不动文件，用户批准后才动文件并按载体分批。过程产物先给蒸馏计划（决策进 ADR、未决进 TODO 或 backlog、经验进 memory 或 rules），确认后才删。用户说「你看着办」仍给具体方案并显式确认一次，不跳过门。

### 落盘

- `delete`：tracked 文档删除后同步相对链接；gitignored 过程产物先蒸馏再删。
- `relocate`：移到归属载体，跨模块真相进根 docs，单模块内部进模块 README，不新建第二份真相。
- ADR 族谱合并：同族决策合并进 `adr-YYYYMMDD-<族>.md`，每个决策保留 `D<n>`、原始日期、原文件名与完整正文；旧文件删除前，族谱决策索引必须已有旧文件名指针，并更新所有引用旧文件名的文档。
- 台账同步 `MEMORY.md`（memory 索引）；不自动 commit，输出建议提交信息由用户决定提交时机。

### 复验与收尾

- 复验按三态收口：通过进入收尾；重跑 `docs check`，ERROR 命中大于 0 立即停下报告，不带着坏链收尾；确定性扫描未验如实标注。
- 重跑 `nexusops-knowledge scan --only <已处理>`，列出剩余 `review` 与 `blocked`。
- 输出删了什么、归位了什么、蒸馏到哪、阻塞项缺哪条、下一步精确命令。

## 输出格式

对用户先说结论（哪些保留、哪些待复核、哪些建议删），再给每类证据与存活副本，最后列需要你确认的项；用户可见文本不出现枚举值、脚本名与内部代号，输出文件里可保留原值。

```text
[decisions] 14 项  保留 11 / 待复核 3
  保留    docs/decisions/adr-...  族谱 ADR（含 D9）
  待复核  docs/decisions/adr-...  单篇 ADR，可考虑合并进族谱
[memory] 4 项  保留 3 / 待复核 1
  待复核  .claude/memory/...  路径引用已过时：../old-repo

小计：保留=...，待复核=...，合并=...，提炼=...，删除=...，阻塞=...
```

删除项必须带 `survivor`，例如 `survivor: adr-20261117-<族>.md#D3`、`survivor: .claude/rules/<规则>.md`、`survivor: docs/architecture/<子系统>.md`。没有存活指针的删除一律阻塞。

## 红线

- docs 是真相源：删除前必须证明事实在别处存活或已不成立，不允许凭感觉。
- tracked 文档删除与链接同步同批完成，不留死链。
- 保护集（`.claude/rules/`、`AGENTS.md`、`README`、现行 ADR、存活需求、活模块 README、第三方 `docs/references/`）只精简不删除。
- 不建清理台账，git log 与 ADR 就是台账，避免制造新的存量。
- 不自动 commit，清理是高风险动作，提交由用户确认；不改源码、不改规则语义。
