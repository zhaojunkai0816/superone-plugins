---
name: pm-prd
description: >-
  当用户说"写PRD"、"建epic"、"epic索引"、"feature规划"、"写需求文档"、"写需求规格"时使用。
argument-hint: "epic 级需求描述，如：做认证管理 epic，覆盖登录/当前用户/个人资料/偏好"
---

# epic 与 feature 契约

把一个 epic 级需求写入 `features/features.json` 的 `epics[]`；结构与文案以 `features.json` 为准，不生成 epic 级 md 视图。

## 产出定位

- 只产 epic 层：写 `features.json` 的 epic 概述、feature 列表和实现顺序；不写 status，feature 状态由各 feature `contract.json` 的 story 汇总。
- feature 挂在 epic 下，描述只在 `epics[].features[]` 写一次；不再有顶层 feature 列表与 epic 级规则。
- story 层归 `/product:pm-story-split`，落 `features/<epic>/<feature>/contract.json` 的 `stories[]`。
- 技术设计归 feature 技术规格（`features/<epic>/<feature>/spec.md`）、`docs/decisions/` ADR 与交付批次记录，不进 contract.json，也不塞回 epic。
- `features/features.json` 是全局最高契约，直接读它，不再生成 `_epic.md`。

## 输入

- 必填：epic 需求描述，说明做什么业务、解决什么问题、覆盖哪些功能域，至少一段话。
- 可选：目标用户、已有 feature 划分、与其他 epic 的依赖或技术时间约束。
- 目标用户缺失时按需求推断，feature 划分缺失时按业务边界拆。
- 用户已有 feature 划分时按其划分，不强行重拆。

## 执行流程

### 第一步：解析 epic 需求

只收敛五件事：

- 一句话定位 epic 做什么，例如「认证管理等于验明身份，加上登录后的个人身份维护」。
- 背景写现状痛点、不做的代价和做的时机，各一句。
- 目标用户用「角色、特征和场景」卡片，不写「所有用户」。
- 成功指标：一句可度量的结果（指标 + 目标值 + 观测窗），如「上线后 2 周 7 日回访率 ≥ X%」；缺数据写「[指标待确认]」，不写「体验更好」。写进 epic 的 `description`，不新增字段、不进 story AC。
- epic 边界列出归属与不归属，不归属的指到对应 epic 或层。

### 第二步：划分 feature

把 epic 按业务边界拆成 2-6 个 feature。一个 feature 是一组高内聚业务功能的容器。

判据：

- feature 等于一个业务对象或一组高内聚操作，加上一致的隔离维度和一个用户目标。
- 命名 `feature-<english-kebab>`，不带序号，实现顺序写进 `features.json` 的 `epics[].order`。
- 一个 feature 下 2-8 个 story，story 体量大致同量级。

反例与代价：

- 按页面划：跨页面业务流程被切碎，单 feature 的 story 无法端到端交付。
- 按共用表划：表是技术事实，按表划让业务对象分散、隔离维度混乱。订单与退款共用表，仍按两个业务对象拆 feature。
- 按接口划：同一业务的多个入口散在多个 feature，story 边界反复跨 feature。

粒度违反案例：

- feature 只有 1 个 story：多半是别的 feature 的一部分，并入或升级为 epic。
- feature 超过 8 个 story：可能该拆 feature，或它本来就是 epic。
- 单 story 显著大于其余 story 之和：回看 feature 划分，或回 `/product:pm-story-split` 拆 story。
- feature 超过 6 个：建议拆成多个 epic，先定 epic 边界。

> 碰到带序号的旧 feature 文件夹（`f0x-<name>/`）：去前缀迁移为 `feature-<name>/`，把原顺序整理进 `epics[].order`。

### 第三步：写 features.json 的 epic 与 feature

- 在 `features/features.json` 的 `prefixes` 注册域前缀：`<prefix>: { "domain": "...", "epic": "epic-<kebab>" }`。前缀小写 2–5 位字母数字，全局唯一，不复用。
- 在 `epics[]` 写 epic：`id`、`title`、`description`、`features[]`（`{ "id", "title", "summary" }` 对象列表）、`order`（story ID 顺序列表）。epic 是最大层级：feature 挂在 epic 下，不再有顶层 features，也不再有 epic 级 rules。
- 不生成 `_epic.md`；要改 epic 描述 / feature 列表 / 实现顺序就改 `features.json`。

内容约定：

- 待确认事项在 epic 级载体维护，每条标负责人与阻塞性（阻塞 / 非阻塞）；story 不重复登记。story 专属未决点才写在该 story。
- 能验收的跨 feature 约束写成对应 story 的 AC（与普通 AC 同一验收口径），不再单列 epic 级规则。
- story 级 AC（含精确取值）由 `/product:pm-story-split` 产出并带 story ID 前缀。
- 实现顺序写 `epics[].order`，一项一个 story ID；批次说明或补充说明另写，禁止在单项内串联多个 ID。

### 第四步：终态核对

落盘前按下面三项核对，不通过即改：

- `epics[].features[]` 的每条都有 `id`、`title`、`summary`，且 `id` 为已注册前缀对应的 feature 目录名。
- story 概要只列一行，不写 AC（归 `/product:pm-story-split`）。
- `epics[].order` 无重复 ID，且引用的 story 已在对应 feature 的 contract.json 中登记或列为待拆。

## 落盘

落盘到 `features/features.json`（全局唯一手写契约），并建 feature 子目录：

```text
features/
  features.json                        ← 本 skill 产：prefixes / epics / features
  epic-<english-kebab>/
    feature-<name1>/                   ← 目录
      contract.json                    ← story 层由 pm-story-split 写入
    feature-<name2>/
```

- epic 文件夹 `epic-<english-kebab>`，带 `epic-` 前缀。
- feature 文件夹 `feature-<english-kebab>`，带 `feature-` 前缀、无序号。
- `.gitkeep` 只在 feature 文件夹为空时占位；`/product:pm-story-split` 落首个 story 时删除。
- 改完 `features.json` 后跑契约校验（`features check`）。

## 红线

体系规约类红线（产品视角、依赖用链接、状态单源、待确认单源）见 `product:requirements-design` 正文与 `references/requirements-lifecycle.md`；本节只列文件操作类：

1. feature 描述只在 `features.json` 的 `epics[].features[]` 写一次，禁建 `feature-<name>/_index.md`，不另建 `_epic.md`。
   - 理由：两处写 feature 描述，改一处忘另一处即双源漂移。
2. feature 文件夹禁带序号。写作 `feature-<name>`，不写 `f0x-<name>`，顺序写进 `epics[].order`。
   - 理由：序号让实现顺序与目录名耦合，调整顺序就要重命名目录并改所有相对链接。
3. 不手写 story。story 由 `/product:pm-story-split` 写入 `contract.json`，本 skill 只在 `epics[].order` 列 story ID。
   - 理由：手写绕过 INVEST 与 AC 粒度校验，story 层质量门失效。
4. 不把 story 级内容或状态写进 `features.json`；全局契约只放前缀与 epic（含 feature 列表和实现顺序），不再单列 epic 规则。

## 输入不足处理

- 仅说「写个 PRD」：追问 epic 做什么业务、覆盖哪些功能域，给示例引导。
- feature 划分不清：按业务边界给候选划分，标「待用户确认」再落盘。
- 需求太大，feature 超过 6 个：建议拆为多个 epic，先定 epic 边界。
- 缺成功指标且无法从背景推断：写「[指标待确认]」进 epic 级待确认事项，不臆造目标值。

## 生成后调整

- 用户调整背景、目标、成功指标、边界：只改 `features.json` 对应条目，不动 feature 枚举。
- 增 feature：在对应 epic 的 `features[]` 加对象条目，建 `feature-<name>/` 目录与 `.gitkeep`，同步 `epics[].order`。
- 删 feature：先确认该 feature 下已拆 story 的处置，再删目录与 `epics[].features[]` 条目。
  - story 迁到其他 feature 或标待确认，不直接删用户产出。
- 漏了 feature：补条目、建目录、插入 `order`，复核依赖与 epic 边界。
- 用户推翻 feature 划分：重写 `epics[].features[]` 与 `order`，旧目录保留待确认或迁移 story。
