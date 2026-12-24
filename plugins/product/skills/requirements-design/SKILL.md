---
name: requirements-design
description: "当用户要判断需求文档放哪条链、定 story、契约与技术设计的边界、做需求文档独立质检，或提到 epic-feature-story 文档体系时使用。"
user-invocable: false
---

# 需求文档方法论

需求与契约落在项目 `features/` 下：顶层 `features/features.json` 是全局最高契约；每个 feature 里 `story-*.md` 是需求内容真相源（用户故事 / AC / Given-When-Then），`contract.json` 只放 story 状态与 AC 的 `test` / `impl` 关联。`docs/` 只放知识库。

## 需求分流

按需求成熟度决定落点，并给出理由：做、不做、先做还是后做。

- 还在脑暴、方案飘忽：走 `pm-brainstorm`，创意清单进 `docs/backlog/`，不提前结构化。
- 有需求池要排序或规划 Sprint：走 `pm-prioritize`，结果进 `docs/backlog/`。
- 已确认要做、能写成产品规格：进 `features/<epic>/<feature>/contract.json`，由 `pm-prd` 写 epic、`pm-story-split` 拆 story。
- story 进入技术设计：契约不再追加 spec 段；feature 技术规格落 `features/<epic>/<feature>/spec.md`，长期决策落 `docs/decisions/` ADR，交付批次记录落 `.claude/delivery/<id>/DESIGN.md`。
- 跨多个 epic 或 feature 的系统架构：进 `docs/architecture/`。

单个 PM 动作直接调对应的 `/product-design:pm-brainstorm`、`/product:pm-prd`、`/product:pm-story-split` 或 `/product-design:pm-prioritize`；本 skill 管路由、边界和独立质检。

## story、契约与交付设计的边界

- story / 契约只写做什么：用户故事、AC（含唯一 `test.layer` 与精确取值）；它们都在同一份 `contract.json` 的 `stories[]` 里，不再有独立的 spec 段；技术规格落 `features/<epic>/<feature>/spec.md`。
- 技术约束与长期决策不进契约：接口 / 数据模型真相落代码 / OpenAPI / DDL；有备选的长期取舍写 `docs/decisions/` ADR。
- 技术规格 `features/<epic>/<feature>/spec.md` 按 feature 聚合关键设计：职责边界与依赖方向、核心机制、页面与交互、运行配置与故障行为、约束与边界；接口字段、数据表、错误码表、代码入口由代码 / OpenAPI / DDL 承载，不在文档复述。
- 交付批次记录 `.claude/delivery/<id>/DESIGN.md` 只记本次实现落位与实施顺序，不替代交付设计。

技术设计边界与 ADR 产出规则归 `product:spec-design` skill；本 skill 只定需求与契约边界。

## story 的产品视角与结构

story 从产品和用户视角写，只写用户可观察的行为与约束。

- 该写：用户故事，写清作为谁、我希望、以便；AC 用 Given-When-Then 写业务行为与精确取值（长度、格式、阈值、默认值与越界），筛选项、交互流程和异常反馈。
- 禁写：权限码、API 路径、类名、方法名、技术机制、DB 字段、实现口径（更新策略、存储或序列化、操作顺序、并发、单号生成）和字段呈现细节（顺序、分组、空态、文案、控件）。
- 必含结构：用户故事、AC。含输入、写入或状态流转的 story 必须有覆盖精确取值与越界行为的 AC，没有就判需求不全。
- 判定口诀：产品经理或用户关心，留下；程序员关心，移走。

## 状态与目录

- 状态只写在 feature `contract.json` 的 story 上，四态是 `planned`、`in_progress`、`blocked`、`implemented`；没有 `status.yaml`。
- `in_progress` 必须填 `remaining`，逐条列未完成项；`blocked` 必须填 `blocked_on`；`implemented` 只改状态，验证证据由 trace 与 git 历史提供。
- 单条 AC 被阻塞或延期时用 AC 上的 `state`（`blocked` / `deferred`）加 `state_reason`，不改 story 状态。
- 不新增「部分实现」状态；部分完成用 `in_progress` 加 `remaining` 表达。
- 唯一写入口是项目的 feature 契约工具（如 `scripts/features.py`）；内容可手改，状态由 CLI 写。
- `story-*.md` 不写状态。状态只在 `contract.json`，写进 md 会形成双源。

目录、契约结构、前缀、生命周期和存量迁移见 [requirements-lifecycle.md](references/requirements-lifecycle.md)。

## AC 与精确取值

- 一条 AC 只含一个可独立判定的结果和一个 Given 分支；同一操作下的字段集、必填标记、提示文案和初始值分别成条。
- 每条 AC 只设一个测试层 `test.layer`，取值小写 `unit` / `api` / `ui` / `e2e`；不再写多值 `层级：`。一个失败模式一个测试层，其他层只写本层独有事实。
- 每条 story 至少一条正常 AC 和一条异常 AC；含输入、写入或状态流转的，再加一条边界 AC。
- 精确取值（长度、格式、阈值、默认值、可配置口径）并入对应 AC 的 Given / Then 文本；不再有独立字段约束表或 R 编号行，AC 自身即可验收。
- 产品级规则只收业务拍板的值；更新策略、存储口径、操作顺序、并发策略和呈现工艺归交付设计或 `architecture/`，不进契约。
- 不做 / 不支持的相邻能力不写进契约；需要约束的不做行为写成 AC，基准没写的能力按 Extra 判定。

写 story 的完整产品视角、AC 细则与文档风格见 `product:pm-story-split` 正文；需要正反例时读 [cases-e2e.md](references/cases-e2e.md)。

## 独立质检

质检在独立会话里做，不共享写作者的上下文。逐项判，任一项不通过就出违规清单。

业务规则：

- 遗漏分支、矛盾规则、未覆盖边界都要点名，不能只写「需补充」。
- 含用户输入的 story 缺精确取值或越界 AC，判需求不全。

产品视角：

- AC 的主语是用户行为。出现「拉取」「返回」「调用」这类接口动词，或结果是字段清单，判技术设计混入需求。
- story 正文出现权限码、API 路径、类名或技术机制，判技术污染。

原子性与单源：按上一节的判据逐条核，任一不满足即判违规；同一约束的取值在多处定义且口径不一，判双源。

判定用 `PASS`、`CONDITIONAL_PASS` 或 `FAIL`，输出违规清单（位置、证据、改法）、漏洞清单和判定理由。

核对或分配 story、AC 的 ID 时，读 `product:pm-story-split` 的 `references/identifiers.md`；ADR 的 ID 归 `product:spec-design` skill。
