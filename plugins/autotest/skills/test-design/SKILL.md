---
name: test-design
description: "测试设计与变异门方法论：编码前产 TEST-DESIGN.md 测试设计，验收时跑 AC 样例变异门（样例值变异与结果变异）。当用户要「产测试设计、设计测试方案、test-design、AC 层矩阵、字段三方对账、结果锚点、样例变异、结果变异、变异覆盖率、ac-examples」时使用。"
user-invocable: false
---

# test-design —— 测试设计与变异门

编码前产测试设计、验收时做变异验证的方法论唯一真相源。本 skill 只做设计与判定，不落测试码、不改生产代码、不定 AC。

## 产物与落点

| 产物 | 落点 | 是否入库 |
| --- | --- | --- |
| `TEST-DESIGN.md` | 调用方指定位置（过程稿） | 否（交付过程文件，默认不入库） |
| AC 测试层 | `features/<epic>/<feature>/contract.json` 的 `acs[].test.layer` | 是（唯一落点） |
| 测试设计模板 | 调用方落点（模板见 `assets/test-design-template.md`） | 由调用方决定 |
| `ac-examples.json` | `tests/mutation/examples/<specId>.json` | 是（版本化测试资产） |
| 通用 runner | `tests/mutation/runner/test_ac_mutation.py`（模板见 [`assets/test_ac_mutation.py`](assets/test_ac_mutation.py)） | 是 |
| 变异工作目录 | 调用方指定（CLI 缺省 `.ac-mutation`） | 否（过程产物） |

## 输入与前置

- `story-*.md` 里的 AC（含精确取值）；`contract.json` 里的 AC ID / `test.layer` / 关联。结果锚点来自交付设计（若有）。
- `command -v nexusops-autotest`：缺失时给安装命令（随团队 CLI 分发），不静默跳过 AC 核对与变异门。
- 项目既有测试结构与真实 Gate 命令：先 Grep 摸现状，不假设项目有某套。
- 核心 skill：
  - `autotest:autotest-loop`（分层判据）
  - `autotest:autotest-loop` 的 `references/testing-layer-boundaries.md`（主断言层归属与去重，设计前必读）
  - `autotest:pytest-autotest`（断言与接口用例 + BDD 剧本 + UI 自动化）
  - `autotest:pytest-autotest` 的 `references/case-design/ui.md`（视觉 AC / 交互面 / 字段三方）
  - 涉字段校验加载 `autotest:pytest-autotest` 的 `references/case-design/field-contract.md`

## TEST-DESIGN.md 结构

1. AC 层矩阵：每行 `AC ID | 主断言层（唯一）| 断言命题 | 其他层证据（只写本层独有事实）| 文案来源 ID | 状态（planned/covered/gap/manual/n-a/redundant）`。套模板 `assets/test-design-template.md`；落盘后跑 `scripts/check_test_design.py <TEST-DESIGN.md>`，零 ERROR 才交。
2. 结果锚点证据映射（有结果锚点时）：每行 `锚点 | 断言层 | 证据断言 | 原产物读取方式`。锚点由交付设计给出，无锚点写「无结果锚点」。
3. 交互面清单：逐项 planned/gap/manual/n-a。项目有 UI 状态契约时消费契约，不另写一份状态表。
4. 字段三方对账：前端规则 × 后端注解 × DB 约束，逐字段一行。每行业务依据写入对应 AC ID，无依据同样上抛。
5. 状态转移矩阵：命中状态机/审批流时给出状态 × 合法转移 × 角色。每条状态与转移转成用例并回指状态 ID。
6. 文案断言：错误提示 / Toast / 空态 / 浮层只写文案表行 ID，不复制字面量；测试从共享 fixture / 常量引用。无表先上抛，不自行改写。

## 层归属与去重

- 每条 AC 设一个测试层 `test.layer`，层名一律小写（`unit` / `api` / `ui` / `e2e`），按 `autotest:autotest-loop` 的 `references/testing-layer-boundaries.md` 两问判据定；唯一落点是 contract.json 的 `acs[].test.layer`，TEST-DESIGN.md 过程稿与它同步。主层写完整断言。
- 其他层只写本层独有事实：unit 写规则 / 分支 / 不变量；api 写协议 / 业务码 / 落库；ui 写渲染 / 交互 / 错误挂载；e2e 写跨页旅程；DB 写方言 / ORM / 事务 / 迁移。
- 不同层可以观察同一现象（如同一句文案），但命题必须是不同失败模式：api 证明服务端契约，ui 证明页面渲染了服务端返回的值；两层硬编码同一字面量才是重复。
- 期望值只在基线定义一次；同一失败模式的完整重复 = 设计缺陷，退回重写；「三层都写更保险」不是理由。
- 禁测清单：枚举 `values()` / `valueOf`、纯 getter/setter/DTO、框架语义、静态页面标题与文案、纯展示组件。这些不占 AC 行。
- 测试预算：一条 AC 一个主层；e2e 只给跨页用户旅程；视觉 AC 走截图 / 人工；不为覆盖率给无行为代码排测试。
- 环境能力门：锁定、限流、多会话、DB 断言等状态型 AC，必须写隔离账号池、数据前缀、只读 DB 的落位；能力缺失标 `gap`，skip 不算 covered，不带病进编码。
- 测试引用 AC：只用标注（Java `@Ac` / pytest `@pytest.mark.ac` / 前端 `ac()`）；标题、docstring、散文注释只写场景描述与失败锚点，不写 AC ID。一个用例只标本用例直接证明的 AC（通常 1 条，最多 2–3 条），不把分组的一组 AC 抄到每条用例；不关联 AC 的用例不挂标注。前端实现侧用 JSDoc `@ac` 标签挂声明，trace 一并扫描实现关联。

## 设计流程

```text
1. 读 contract.json 的 AC（含精确取值），跑项目契约工具的 trace（如 `scripts/features.py trace`）拿机器清单
2. 摸项目既有测试与结构（Grep），复用现状
3. 三路对账：AC 覆盖 | 接口校验约束 | 字段三方契约
4. 映射 AC → 主归属层与证据断言；测试层写回 contract.json 的 acs[].test.layer；同层去重后再进矩阵
5. 收口 TEST-DESIGN.md（六节齐全，逐行状态与断言意图）
6. 命中样例变异门触发条件时同批产 ac-examples.json 与 runner 命令
7. 设计缺口 / 不可验 AC / 未定义交互态上抛，不带病进编码
```

## AC 样例变异门（条件门）

触发条件（满足任一）：

- story 的 AC 含精确取值约束（长度、格式、阈值、默认值等）
- 命中状态机 / 审批流 / 权限流转
- 涉及金额、计费、价格、折扣、额度
- 样例能表达为「输入 + 期望」的机器可核对对
- 交付设计声明了结果锚点

不触发记 `SKIP(不触发: 理由)`：纯 UI 布局/视觉走查、纯文档/配置/基建、无业务规则的 CRUD 透传、全部展示链且已写「无结果锚点」。

命中后必读 [references/ac-example-mutation.md](references/ac-example-mutation.md)，不凭本节自行设计 schema：样例 schema、runner 契约、CLI 执行命令、两类变异（样例值 / 结果）的判据与等价变异处置都在该文件。

判定：

- 两类变异全 killed 且无 error = `PASS`
- `survived` 返工补断言或改表驱动
- `error` 修 runner/环境，修不了记 `SKIP(未验)`，不算 PASS
- 变异覆盖率与变异检出率分开报，不合并成一个「通过率」
  - 两个指标的定义与低值处置见 [references/ac-example-mutation.md](references/ac-example-mutation.md)

## 验收模式

1. 有 `TEST-DESIGN.md` 时逐条对照：设计条目未落码 / 断言不到位 / 实现偏离设计。设计外新缺口单独列出，不重新枚举整套场景。
2. 无设计产物时做整体覆盖核对：逐条 AC 标覆盖/缺口/冗余，核对层级别错配（ui/e2e 型 AC 不得只被 api 用例覆盖）。冗余项给退役建议（删 / 并 / 降为 smoke），不只标「冗余」。
3. 有结果锚点时执行结果变异，分报覆盖率与检出率，survived 逐条给返工建议。
4. 业务链路覆盖矩阵：以用户旅程为一等单位，列 `业务链 | 需求 ID | 层 | 机检结论 | 缺口/备注`。每 story 有行，纯后端行为用 `非用户可见` 显式记账，层取小写 `unit` / `api` / `ui` / `e2e`，不写测试路径/nodeid。
5. 追溯优先用项目的 `features trace` 派生报告：读 contract.json 与测试引用，按 `test.layer` 统计测试层覆盖，并汇总实现源文件的 AC 引用；其他层引用只记证据，不要求。

## 自查门

- 六节齐全，每行有状态 + 断言意图 + AC ID，无静默遗漏。
- AC 矩阵过机检：`python3 scripts/check_test_design.py <TEST-DESIGN.md>` 零 ERROR（主断言层唯一、文案引用编号、状态合法）。
- 有结果锚点时每条结果锚点有证据映射，无映射项已上抛。
- 字段三方对账逐行有业务依据。
- 每条 AC 有唯一主断言层；其他层只写本层独有事实，同一命题无第二个完整 owner。
- 禁测清单与测试预算已执行；状态型 AC 有隔离账号池 / 数据方案，缺失已标 `gap`。
- 文案只引用文案表行 ID，测试无多份字面量副本。
- ui 负向与 api 直调负向只在「前端可绕过、后端必须拒绝」的安全边界成对；普通字段提示不重复断言。
- 视觉/交互 AC 逐条映射到可观察断言，manual 显式登记。
- 命中样例变异门时样例已产：每 AC 有样例、每锚点有结果变异样例、值全为字符串、runner 命令已写明。
- 验收时两个变异指标已分报，survived/error 已处置。
- 全覆盖不造、有缺口不瞒。

## 输出

- 设计模式：`TEST-DESIGN.md` 全文交调用方落盘。
- 命中样例变异门时另附 `ac-examples.json` 全文与 runner 命令。
- 验收模式：测试覆盖报告 markdown，含 AC 覆盖统计、结果锚点核验、样例变异门结果（两类变异分列 + 两个指标）、覆盖矩阵、待确认点与置信度。
- 返回时结论先行，再给证据（命令/路径），不裸内部代号。

## 执行约束

- 不写生产代码、不写测试码、不定义或改 AC。
- 本 skill 只做测试资产变异，不做源码变异与 CRAP/DRY 硬门。
- 结果锚点由设计侧产出，本 skill 只做映射与验证。
- 不自行定义「什么算成功」。
