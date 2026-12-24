---
name: pm-story-split
description: >-
  当用户说"用户故事"、"需求拆解"、"写 user story"、"拆分 story"、"拆 feature"、"AC"、"验收标准"时使用。
argument-hint: "feature 描述或 epic _index.md 的某个 feature，如：拆 feature-authentication 的登录相关 story"
---

# story 拆分

把一个 feature 拆成若干 story：内容写入 feature 的 `story-*.md`（需求内容唯一真相源），同时在 `contract.json` 的 `stories[]` 登记 story 状态与 AC 关联。每条 story 是可独立交付的用户故事，包含 AC。story 只写功能与验收（精确取值并入 AC）；字段呈现和交互细节移到交付设计或 `docs/architecture/`。

拆分前若不确定 story 与契约的边界，读 `product:requirements-design` 正文的「story、契约与交付设计的边界」节。规约已清楚就不加载。

## 输入

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| feature 描述 | 是 | 要拆的 feature 做什么，可粘贴 epic `_index.md` 对应段 |
| 已知 story 边界 | 否 | 用户若已有 story 划分就按其划分，否则按拆分模式自动拆 |
| 业务规则 | 否 | 已知规则直接填，未知标「[业务规则待确认]」 |
| 字段约束 | 否 | 已知取值直接填，未知标「[约束待确认]」，不臆造 |

## 拆分流程

### 第 1 步：梳理 feature 全貌

- 列出涉及角色：谁会用，包括终端用户、管理员和运营。
- 列主路径与分支路径。
- 区分规则层级：跨 AC 的不变量，与字段级取值（必填、长度、唯一和默认值）。
- 列可独立验证的功能点。

完成判据：能写出一条用户目标与至少一个异常分支。

### 第 2 步：选拆分模式

| 拆分模式 | 适用场景 | 示例 |
| --- | --- | --- |
| 按工作流步骤 | feature 是一个完整流程 | 下单流程拆成选商品、填地址、选支付和确认订单 |
| 按业务规则变体 | 同一功能有多种规则 | 优惠计算拆成满减、折扣券、积分抵扣和组合优惠 |
| 按数据操作（CRUD） | feature 围绕一个数据对象 | 地址管理拆成新增、编辑、删除和设为默认 |
| 按角色视角 | 多角色使用同一功能 | 订单管理拆成用户看订单、商家处理订单和运营查数据 |
| 按复杂度递进 | 功能有简单版和完整版 | 搜索拆成关键词搜索、筛选过滤、搜索建议和搜索历史 |
| 按交互域 | feature 是整页或整模块迁移 | 地区设置页拆成查看分类、维护分类、归类城市和保存 |

- 先看 feature 像哪种模式，混合型组合使用。
- 目标是每条 story 端到端可交付，并在一个迭代内完成。
- 往已有 feature 加 story 前，先列现有 story 的拆分轴与体量；新 story 必须与同一拆分轴一致。
- 业务对象或隔离维度不同时，先回 `/product:pm-prd` 拆 feature，不硬塞进现有 feature。

### 第 3 步：校准粒度

命中任一即调整：

- story 数少于 2：可能太粗，检查是否有隐藏子功能。
- story 数超过 8：可能太细，或 feature 本身该拆成多个 feature，回看 epic `_index.md`。
- 一条 story 出现第二个「我希望」：检查是否该拆。
- 一条 story 覆盖两个以上可独立交付的交互域（查看、维护、搬运或保存）：拆。
- 单 story 的 AC 数达到同 feature 兄弟 story 中位数的 2 倍，或超过 20：强制拆分复核；确需保留须在拆分说明中给理由。
- 每条 story 端到端，包含前端交互、后端逻辑和 AC。
- 禁止横切「前端 story 与后端 story」；横切 story 无法独立交付。

拿不准就读 [references/story-granularity.md](references/story-granularity.md)，里面有 scope、兄弟对照和 feature 边界的判据与反例。粒度已清晰就不加载。

### 第 4 步：写 contract.json 的 story

在 feature 的 `story-*.md` 写入需求内容，并在 `contract.json` 的 `stories[]` 增加对应 story / AC 条目：

```json
{
  "id": "auth-001",
  "slug": "password-login",
  "title": "密码登录",
  "status": "planned",
  "user_story": "作为……我希望……以便……",
  "acs": [
    { "id": "auth-001-ac1", "summary": "正常登录",
      "scenario": { "given": "……", "when": "……", "then": "……" },
      "impl": [], "test": { "layer": "api", "link": [] } }
  ]
}
```

写内容：用户故事、Given-When-Then AC（每条一个 `test.layer`，值小写）。契约不装业务规则 `rules`、字段约束表、依赖或技术设计；可验收行为与精确取值一律写 AC。

#### 精确取值规则

涉及用户输入、数据写入或状态流转的 story，AC 必须覆盖字段取值约束（必填、长度、格式、唯一、默认值与越界）；纯查询、纯展示可以省。

- 精确取值并入对应 AC 的 `given` / `then` 文本（如「登录账号长度小于 3 或大于 64 字符」），不另设字段约束表或 R 编号。
- 同一字段的必填、长度、格式、唯一和默认值各自成条 AC（或写进对应越界 AC 的 Given 条件）；构造一个输入能让子句 A 失败而 B 成立，就必须拆条。
- 取值只在一处定义；交付设计和代码引用 AC ID，不重抄取值。
- 取值写进交付设计、契约外文件或不写，同样返工，因为单源在 AC。
- 有值可判定，不写「合理长度」「必要字段」；只收业务拍板的产品级值，实现口径（更新策略、存储或序列化、操作顺序、并发、单号生成）与呈现工艺（校验时序、trim 实现、DB 类型、字符集、文案措辞、控件选型）归交付设计、`docs/architecture/` 或 ADR。

#### ID 规则

- 前缀先在 `features/features.json` 的 `prefixes` 注册；story 稳定 ID 形如 `<prefix>-<NNN>`，全小写，三位补零，同前缀内分配后不重排、不复用。
- AC 标签一律带 story ID 前缀：`<id>-ac<n>`，便于 `grep <id>` 同时命中需求定义与代码引用。
- 领域不变量用 `<prefix>-inv<n>`。
- 域前缀不得取保留词 `AC`、`INV`、`D`、`ADR` 或 `PLAT`；跨域约束归权威域或 `PLAT-INV<n>`。
- 每条 AC 只设一个测试层 `test.layer`（`unit`、`api`、`ui`、`e2e` 之一），不写多值层级；测试用 `@Ac` / `@pytest.mark.ac` / `ac()` 标注 AC ID，前端实现用 JSDoc `@ac` 标签，只标本用例直接证明的 AC，标题与散文注释不写 AC ID。
- 拆分或合并 story 时，旧 ID 标 `superseded` 废弃，新 story 取新号；已删 ID 永不复用。
- 验收：`grep -rn "<ID>" features <code-root>` 必须同时命中定义处和引用处。
- 完整标识总表、定义处、测试层引用与存量短号迁移见 [identifiers.md](references/identifiers.md)。

#### 内容与关联

`story-*.md` 写需求内容（用户故事 / AC 场景 / 摘要），`contract.json` 写 `status` / `remaining` / `blocked_on` 与 AC 的 `test` / `impl` 关联；md 不写状态，`status` 四态取 `planned` / `in_progress` / `blocked` / `implemented`；`in_progress` 必须有非空 `remaining`，`blocked` 必须有 `blocked_on`。

### 第 5 步：质量评估

#### 产品视角

- story 只写用户可观察的行为与约束，不写权限码、API 路径、类名、方法名、DB 字段或技术机制。
- 字段呈现细节，包括顺序、分组、空态、文案和控件，移到交付设计或 `docs/architecture/`。
- 判定口诀：产品经理或用户关心，留下；程序员关心，移走。

#### AC 质量

每条 AC 必须满足：

- 具体：Given 有明确业务前提，例如「用户已登录且余额不少于 100」，不是「用户已登录」。
- 可测试：Then 有可验证的业务结果，例如「订单状态变为已支付且扣减余额」，不是「支付成功」。
- 业务行为：主语是用户行为，禁用接口动词（拉取、返回、调用），禁把字段清单当 AC。
- 单一判定：一条 AC 只含一个可独立判 pass/fail 的结果。同一操作下的字段集、必填标记、提示文案和初始值分别成条。
- 单一场景：一条 AC 只覆盖一个 Given 分支。权限有无、修改或删除等不同场景各成一条；禁止在 Given 里用「或」，也禁止在 Then 里并列分支。
- 覆盖边界：每条 story 至少一条正常 AC 和一条异常 AC；涉及输入、数据写入或状态流转的，再加至少一条边界 AC。
  - 边界取空值、超限、重复提交或状态非法转换之一，精确取值写在 Given 条件里。
- 非功能指标可量化时写成 AC；不可量化就不臆造。

边界：同一业务结果的多个自然 UI 效果不拆，例如「提示保存成功、关闭弹窗、列表刷新」是一条保存结果，不是三条 AC。

#### 精确取值质量

精确取值约束（必填与否、长度上限、唯一性、格式、取值范围、默认值和枚举取值）必须满足：

- 单一谓词：一条 AC 只表达一个可独立失败的约束；同一字段的必填、长度、格式、唯一和默认值分别成条，各拿一个 AC ID，例如 phone 的必填与长度分开。
- 有值有理由：约束可判定，不写「合理长度」「必要字段」。
- 互补不复述：取值只在 AC 的一处定义，其他 AC 或代码引用该 AC ID，不重抄；同一约束在多处定义且口径不一，判双源。
- 可承接：每条约束取值必须有越界 AC 承接；没有就把 AC 补出来，不留裸约束。
- 产品级：只收业务拍板的值，不收实现口径（数据更新策略、存储或序列化口径、操作顺序、并发策略和单号生成机制）与呈现工艺（校验时序、trim 实现方式、DB 类型、字符集、错误文案措辞和控件选型）；后者归交付设计、`docs/architecture/` 或 ADR，产品侧只写用户可观察结果。

任一项不满足即返工；返工项写进评审材料，不带进下一条 story。

越线的代价：story 退回技术设计，AC 无法逐条验收，约束取值双源漂移。

#### 文档风格

- 卡片优先，少用表格；权限矩阵这类二维对照才用表。
- 卡片单块不超过 300 字；长内容拆小节；标题用名词短语，不跳级。
- 列表两项以上用列表；禁止嵌套全角括号。
- 落盘后由主会话跑项目 feature 契约校验（如 `scripts/features.py check`），校验 story md 与 contract.json 对齐，ERROR 必须零命中；PM 不跑。

### 第 6 步：INVEST 校验

按 I、N、V、E、S、T 过一遍。重点判据：

- Independent：删掉这条 story，其他 story 还能独立交付吗？有循环依赖就合并或重拆。
- Small：一个迭代内能完成吗？超出就继续拆。
- Testable：AC 具体到 QA 能直接写用例吗？精确取值有明确值吗？

其余三项，即 Negotiable、Valuable 和 Estimable，按通用 INVEST 含义判。不通过就标警告并给修正方案。

### 第 7 步：落盘

落盘到 feature 的 `story-*.md`（需求内容）与 `contract.json`（状态与关联索引）：

```text
features/
  features.json                      ← 全局：前缀、epic（含 feature 列表）、实现顺序
  epic-<name>/
    feature-<name>/
      contract.json                  ← 唯一契约：本 skill 写 stories[]
      story-<简短标识>.md             ← 需求内容（用户故事 / AC）
```

- story 的 `slug` 用内容语义的 kebab，同 feature 内不重复；禁 `todo-001` 这类编号名。
- 新建 story 时 `status` 写 `planned`，`remaining` / `blocked_on` 留空；状态更新走项目 feature 契约工具。
- feature / epic 状态由脚本按 story 汇总，不落文件。
- 待确认事项在 epic 级载体维护；story 只列本 story 专属未决点，与 epic 重复的引用 epic。
- 拆分说明写进评审材料或交付卡。
- 拆分或重编号会影响 AC ID 这些跨文档与代码的追溯锚点。拆 story 或重编 AC 后，同批列出并更新引用方，包括契约、交付设计、测试和映射表，避免 ID 悬空。

## 红线

体系规约类红线见上一节「质量评估」；目录与状态红线随落盘模板核。本节只列文件操作与返工触发类：

1. story 不反向挂 spec 链接；story 依赖用 `[xxx](xxx.md)` 相对链接，不用纯文本。
2. 不手写 epic。epic 由 `/product:pm-prd` 写入 `features/features.json`，本 skill 只在既有 feature 下拆 story。
3. 以下任一即返工：AC 标签是裸编号（缺 story ID 前缀）；AC 缺 `test.layer` 或写多值 / 大写；story 前缀未在 `features.json` 注册；`story-*.md` 缺用户故事 / AC 场景；story md 与 `contract.json` 的 AC ID 列表不一致。
4. 状态不写进 story 视图或任何 Markdown；只写 contract.json 的 story，AC 例外用 `state` 加 `state_reason`。

## 输入不足处理

- 没给 feature：用 AskUserQuestion 问要拆哪个 feature，候选从 `features.json` 的 `features[].id` 列，不猜。
- 仅一句话 feature：先输出 feature 功能全貌脑图，确认范围后再拆 story。
- feature 太大，超过 8 条 story：建议回看 epic 的 `features` 划分，可能该拆成两个 feature。
- 缺业务规则标「[业务规则待确认]」；字段取值未知标「[约束待确认]」。
- 字段取值未知标「[约束待确认]」，并列进 epic 待确认事项，给可能的假设供用户确认，不臆造值。

## 相关技能

- `/product:pm-prd`：先写 `features.json` 的 epic 与 feature 划分，再用本 skill 拆 story。
- `/product-design:pm-brainstorm`：feature 还在脑暴阶段、未确认要做时，先脑暴入 backlog，确认要做再走本 skill。
- `/product-design:pm-prioritize`：多条 story 并行时排优先级、规划 Sprint，排序结果落 backlog，不进 features。
