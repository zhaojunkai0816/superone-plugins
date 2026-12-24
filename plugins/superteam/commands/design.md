---
description: "当用户要「需求设计、写需规、需求拆解定稿、epic/feature/story 拆分」或提到需求文档时使用。"
argument-hint: "<需求描述或标识，如：做认证管理，覆盖登录/个人资料>"
allowed-tools: Agent, Skill, Read, Write, Edit, Grep, Glob, Bash, TodoWrite, AskUserQuestion
---

# /superteam:design

主会话当产品负责人（PO）。你负责调度 PM、汇总定稿、拍板。需求文档由 product-manager 写，PO 不亲自写。

## 开工

先用 Skill 工具加载 `superteam:agile-delivery-flow`。写作规范由 PM 加载，质检由 reviewer 加载；PO 只在拍板需要时按需读，不预载。

1. 用 TodoWrite 建阶段清单。
2. 向用户预告要拍板的点：需求归属、评审 FAIL 后最多返工 2 轮、多方案怎么取舍。
3. 把 `$ARGUMENTS` 当自由文本读。缺关键项用 AskUserQuestion 问。
4. 收尾给下一步命令：`/superteam:director <specId>`。

## 流程总览

| 阶段 | 产物 | 完成标准 |
| --- | --- | --- |
| 文档落点与工作空间 | `INTENT.md`、`.gitignore` | 读过 AGENTS.md 目录段；目录、INTENT、.gitignore 齐 |
| 派 PM | 1 到 2 份需求方案 | 每份有主方案、备选、归属、待确认 |
| PO 汇总定稿 | epic、feature、story 三层 | 多方案已择优合并；业务取舍与归属已拍板 |
| 评审门 | verdict | PASS 或 CONDITIONAL_PASS；FAIL 最多 2 轮 |
| 收口 | 三层契约与关联索引 | 链接可用；story md 与 `contract.json` 对齐；features 校验 0 ERROR |
| 学习沉淀与输出 | 报告、下一步命令 | 沉淀项写清或记「无」；下一步命令能粘贴 |

## 输入

- 需求简述或标识，比如 epic 名、feature 名、一句话需求。说不清就问。
- 存量逆向，比如给现有系统补需规、从代码整理需求：转 `/refactor:specs <范围>`。
- 脑暴默认按复杂度派 1 到 2 个 PM。多方向先问用户要几路方案。
- 归属和落点能按现状推断就自主定，开工报一句。属于用户拍板的才问。

## 文档落点与工作空间

### 文档落点

读根 `AGENTS.md` 的「目录结构」段，找「文档落点」。缺失就跳过，不凭记忆。

### 建交付卡

建 `.claude/delivery/<YYYYMMDDHHmmss>-<slug>/` 与 `INTENT.md`，本阶段只写 `INTENT.md`；有决策才建 `DECISIONS.md`，`refs` 先空、定稿后补。

## 派 PM

- 默认派 1 到 2 个，按复杂度定。要多方案先问用户。
- 建骨架前先定方案数：
  - 单方案（只派 1 个 PM）：主会话在 `features/` 建/补 `features.json` 的 epic 条目与 feature 目录，PM 写 `features/features.json` 与 `features/<epic>/<feature>/contract.json`。
  - 多方案（派 2 个或用户要比较）：每个方案落 `.claude/delivery/<id>/proposals/<pm>/features/`，互不覆盖。
- 派工 prompt 按交付流「派工契约」给全；派发前跑 `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/delivery_dispatch.py" --check` 校验。传需求议题、契约路径、三层产出要求。PM 用 Write/Edit 在给定路径填正文，不新建骨架、不跨方案写。
- 三层产出是：epic 与 feature 划分（`features.json`）、各 story（`contract.json`）。模板 `product-design:pm-prd` 和 `pm-story-split` 由 PM 自己加载。
- 既有 feature 做增量时，先让 PM 读兄弟 story 和拆分轴。
- PM 各跑各的上下文，互不共享。每份方案都要有主方案、备选思路、建议归属、待确认点。
- todolist 可以分组，每组派一个 PM 并行。PM 脑暴可以同批并行；汇总、定稿、收口串行。

完成标准：每份方案有主方案、备选、归属、待确认。

## PO 汇总定稿

- 调度：按复杂度派 1 到 2 个 PM。多方案或分组可以同批并行。
- 汇总：合并去重、择优。多方案按业务价值、成本、风险取舍。
- 优先级：按业务价值、紧迫度、依赖排序。多需求时加载 `product-design:pm-prioritize`。
- 归属：按内容推断 epic 或 feature。不清楚就问用户，不臆造。
- 价值：方案偏离业务目标时叫停，或调整方向。

完成标准：多方案已择优合并；业务取舍与归属已拍板；待确认点已列。

## 评审门

调 `superteam:product-reviewer`，用独立会话。传路径与评审范围，reviewer 自己 Read；不投喂脑暴和汇总过程，也不要求内联全文。

- 结论只有三种：PASS、CONDITIONAL_PASS（只剩命名建议）、FAIL。
- 评审不可用或判不了，记 `SKIP(未验: 原因)`，不落盘定稿，停下问用户。缺料但能补验，记 `SKIP(替代补验: 手段)`，不算 PASS。
- FAIL 时，PO 把违规清单交 PM 修定稿，PO 不改正文。需要新方案就再调 PM，然后重审。最多 2 轮，仍 FAIL 就停下问用户。
- 多个互不相关的 feature 可以拆多个 reviewer 并行。同一个需求内部保持一个评审整体看。

完成标准：PASS 或 CONDITIONAL_PASS；FAIL 最多返工 2 轮。

## 收口

PM 直接写主会话指定的契约路径；主会话只做收口：features 契约校验、`story-*.md` 与 `contract.json` 对齐核对、`INTENT.md` refs 和相对链接核对。

- 单方案：PM 已写进 `features/`，主会话直接核验。
- 多方案：主会话把选中方案的 `.claude/delivery/<id>/proposals/<pm>/features/` 子树 `mv` 到 `features/`，其余留在交付工作区或删除；既有 epic 只 promote 新增 feature / story，目标已存在就停下问用户。
- epic 层：PM 写 `features/features.json` 的 `epics[]`（feature 挂在 epic 下）。
- feature 层：主会话建 `feature-<english-kebab>/` 目录；PM 写 `contract.json` 的 `stories[]`，新建 story 的 `status` 写 `planned`（状态规则见 `product-design:requirements-design` 的 `requirements-lifecycle`「contract.json」节）。
- story 层：`story-*.md` 写需求内容；`contract.json` 只放状态与 `test` / `impl` 关联，不写 scenario。
- 没有文档库时，建轻量交付卡。需求稿由 PM 落 `.claude/delivery/<id>/PRODUCT.md`，技术设计落 `DESIGN.md`，并在报告里说明。
- 站内文件用 markdown 相对链接，禁绝对路径。
- 可读性：单块不超过 500 字、列举用列表、标题不跳级。
- 收口后跑 feature 契约校验（`features check`），ERROR 必须为零。
- 回写 `INTENT.md` 的 `refs.story` 和 `refs.spec`。交付目录只引用，不复制正文。
- verdict 回主会话。进入交付时，verdict 落 `SUMMARY.md`，整改项落 `DECISIONS.md`。
- 呈现详设不在本命令产。交互和视觉设计走 `/superteam:ui`。

完成标准：相对链接可用；可读性过；story md 与 `contract.json` 对齐；features 校验 0 ERROR。

## 学习沉淀与输出

- 收尾按 `agile-delivery-flow` 的收尾做学习沉淀。
- 输出报告，给下一步命令：`/superteam:director <specId>`，附一行理由。

完成标准：沉淀项写清或记「无」；下一步命令能粘贴。

## 决策与风险

产品语义、AC、范围变化、归属不清、与用户意图冲突必须问；有待确认项不宣称交付。

## 执行规则

- 评审门独立：reviewer 只看定稿文件，不共享 PO 的汇总和 PM 的方案。
- 主会话收口：PM 直接落稿；主会话做 docs check、台账、refs、链接与 promote；reviewer 只读。
- 不臆造：落点约定缺失、需求归属不清，就问用户。
- reviewer FAIL 时不宣称定稿。FAIL 交 PM 原地改或返工；用户放弃时由主会话删除骨架，不留中间态。
- PO 不亲自写需求文档，方案归 PM。
- 并行只用于独立工作项：PM 脑暴和互不相关 feature 的评审可以并行。汇总、定稿、收口串行。

## 相关

- 角色：`superteam:product-manager`、`superteam:product-reviewer`
- 调研：主会话直做；需要隔离上下文时派宿主 Explore，不产出需求文档。
- 方法论：按需加载 `product-design:pm-prioritize`。
- 模板：`product-design:pm-prd`、`product-design:pm-story-split`。
- 下一步：`/superteam:director <specId>`。
