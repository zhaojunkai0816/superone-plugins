---
description: 自动化测试补全入口（手动触发）——覆盖率与缺口驱动的补测编排。读项目上下文与真实门禁命令 → 按栈采集单测/接口/UI 运行时覆盖率（无产物则跑现有测试采集）→ autotest-loop status/next/round → 缺口按测试分层边界归因（后端单元/接口、前端组件/单元、UI/E2E、视觉）→ 结合 AC 分层与视觉 AC 映射、字段契约三方一致性（前端规则 × 后端注解 × DB 约束）设计场景 → 调对应 autotest skill 落码 → 跑项目单测门与接口门、过防退化门、diff 验收并更新 summary。不写生产代码、不造 AC、不掩盖缺口。当用户要「补全自动化测试、补测、覆盖率缺口补齐、前端测试补齐、UI 场景补测、字段边界/必填长度补测、视觉 AC 没测、测试覆盖不够」时使用。
argument-hint: "<补测范围，如：订单模块；可省略，默认全仓>"
allowed-tools: Read, Glob, Grep, Bash, Write, Edit, Skill, TodoWrite, AskUserQuestion
---

# /autotest:gaps —— 自动化测试补全

> Windows 提示：文中 `python3` 命令按 `python3 → python → py` 择一执行；解释器先用 `command -v` + `--version` 探测，跳过 WindowsApps 商店 stub。

覆盖率与缺口驱动的补测编排入口。本命令只做编排：方法论、场景模板、断言纪律、分层判据全部以 autotest 插件的 skill 为唯一真相源，不在此复制。项目特化的 Gate 命令、陷阱、契约从项目 `.claude/rules/` 读取（存在则读、缺失如实标待确认），不凭记忆。

**进度跟踪**：开工先用 TodoWrite 按下方各阶段建任务清单，进入某阶段置 in_progress、完成即置 completed，让用户全程看得到进度。

**交互约定**：开工先报预估量（覆盖率采集要跑现有测试套件，先给量级与耗时预估再开跑）；收尾必给「下一步精确命令」（缺口未补完给下一轮 `/autotest:gaps <范围>`，补完给复跑核验命令，可直接粘贴 + 一行理由）。

## 定位与边界

- 做：盘点测试缺口 → 判层排队 → 设计场景 → 落测试码 → 跑测验收 → 记录轮次。
- 不做：改生产代码（归各栈 developer）、定义/修改 AC（归需求侧）、写库（DB 断言只读）、默认提交或 push。
- 不造覆盖：全覆盖不硬造、有缺口不瞒、不可测如实标原因；禁用无断言用例、mock 剧场、只刷行数的测试。
- 不重复方法论：本文件只写执行顺序与落点；怎么设计、怎么写、怎么断言，加载对应 skill 后照做。

## 前置检查（缺失如实报，不静默降级）

1. 项目上下文：加载项目上下文与 rules；缺项标「项目未初始化」，不阻塞（环境体检交 `/project-workspace`）。
2. 机器私有配置：存在项目根 `project.local.yaml` 时用 `eval "$(nexusops-plugins env)"` 取机器私有 KEY（测试库/账号/服务地址从 KEY 取，不猜；不 source YAML）。
3. 依赖探测（按项目栈，缺什么报什么 + 安装方向）：
   - 接口测试：`command -v uv`（团队统一 uv + ruff + pytest）。
   - Java 覆盖率采集：`command -v mvn` / `java`。
   - 前端单测/覆盖率：`command -v pnpm` / `node`。
   - 覆盖率闭环：`command -v nexusops-autotest-loop-cli`（缺则报 `npm i -g @nexusops/plugins-autotest-loop`，不静默跳过）。
   - UI 运行时快照：`nexusops-fe-coverage-agent`（独立仓采集件；未接则 UI 轮标「无实时快照」，不伪造）。
4. autotest 插件是否可用：需要加载 `autotest:autotest-loop` 等 skill；不可用 → 报 `/plugin install autotest@nexusops-plugins --scope project`，停止补测（不凭通用记忆替代）。

## 1. 恢复上下文与摸清测试现状

- 扫测试目录与现有测试资产：
  - 后端 `tests/`、`unit_tests/`、`tests/e2e/`（pytest / pytest-playwright）。
  - 前端 vitest 目录、Playwright E2E 目录。
  - 项目既有 page object / fixture / factory 结构（复用现状，不另起一套）。
- 从构建配置提取真实命令：`pom.xml`/`build.gradle`、`pyproject.toml`/`pytest.ini`（markers）、`package.json` scripts、coverage 配置（jacoco / pytest-cov / vitest coverage）。项目真实单测门与接口门命令优先。
- 记录目标范围：从用户话里取目标模块或路径；没说就按整个仓（`nexusops-autotest-loop-cli config` 输出 `unit` / `auto` 的采集范围）。

## 2. 准备工作区与基线

- 先加载 `autotest:autotest-loop`（机制必循，用 Skill 工具加载；不凭记忆）。
- 项目根无 `.autotest-loop/summary.json` → 跑 `nexusops-autotest-loop-cli init`；配置缺项看 `config` 输出的 `kinds`，在项目根 `project.yaml`（机器私有路径进 `project.local.yaml`）补 `nexusops.autotest_loop` 的 `unit` / `auto` 采集块。
- 已有工作区 → `nexusops-autotest-loop-cli status` 看当前四格与 `stale` 标记，`next` 看上一轮待办；不重置 summary。
- 定本轮口径：`kind` 取 `unit` / `auto`，`source` 取 `java` / `web`；前后端分开算，不混账。
- loop 数据序列（本轮必跑，不是可选）：

```bash
nexusops-autotest-loop-cli config
nexusops-autotest-loop-cli init
nexusops-autotest-loop-cli status
nexusops-autotest-loop-cli next --top 10
nexusops-autotest-loop-cli round unit      # 或 round auto；一次 auto 可同时出前后端
```

> 覆盖率暂时采不到时，`round` 可跳过并在产出标明原因，但 `suggest` 的弱信号也要结合第 4 步三路缺口一起看，不能只靠覆盖率一条腿。

## 3. 采集覆盖率（按链，能采的采、采不到的如实标）

| 链 | 采集方式 | 产物 |
| --- | --- | --- |
| 后端单元 | `mvn test` + JaCoCo agent（按 `jacoco:jacoco`）或 pytest-cov | `.exec` + 同源 classes |
| 接口运行时 | 真栈跑现有接口用例 + 容器 JVM agent（按 `jacoco:jacoco`） | `.exec` + 同源 classes |
| 前端单元/组件 | `vitest run --coverage`（配置参照 `web:web-unit-test`） | istanbul `coverage-final.json` |
| UI 运行时 | 部署页人工/E2E 操作快照（`nexusops-fe-coverage-agent`） | istanbul 快照 |

- 同源硬约束：`.exec` 与 classfiles 必须同一次构建；前端 JSON 配 `--source-root` 指向仓根。
- 项目没有覆盖率配置 → 本轮先补采集能力（按对应 skill 配），配置不了就明确报「无法采集」，改用 AC/契约/交互面缺口驱动（见第 4 步），不伪造数字。
- 跑测失败先分类：断言失败 / 通信异常 / 服务没起；环境问题不记为测试缺口。

## 4. 缺口盘点（覆盖率之外三路必做）

覆盖率只回答「哪行没被跑到」，不回答「哪些承诺没人验」。三路都要：

1. AC 分层与视觉 AC：跑项目契约工具的 trace（如 `scripts/features.py trace`）拿机器清单，逐条 AC 确认对应层用例（api / ui / e2e / unit），ui/e2e 型 AC 不得只被 api 用例覆盖。
   视觉/交互 AC 按 `autotest:pytest-autotest` 的 `references/case-design/ui.md`「AC 分层与视觉层 AC 一一映射」映射到具体断言，无法自动化的显式标 manual。
2. 字段契约三方一致性：按 `autotest:pytest-autotest` 的 `references/case-design/field-contract.md` 逐字段对账前端规则 × 后端注解 × DB 约束；判定前端严 / 后端严 / DB 严 / 缺失。UI 负向只在「前端可绕过、后端必须拒绝」的安全边界与 API 直调负向成对；普通字段提示三层各测职责，不重复同一断言。
3. 交互面与场景矩阵：按 `case-design/ui.md`「交互面清单」~「场景矩阵」扫页面态/角色/数据态/浮层/状态流转/空加载错误/并发，标 covered / gap / manual / n-a。

## 5. 判层与排队

- 每个缺口按 `autotest:autotest-loop` 的 `references/testing-layer-boundaries.md` 判层：后端单元 / 接口 / 前端组件单元 / UI-E2E / 视觉；先判层再写用例。补测前查该失败模式是否已在其他层完整断言，有则标 `redundant` 不落码。
- 按 loop 的 ROI 四区分级排队（豁免区 / 便宜区 / 容器区 / mock 区）；装了 `code-quality:quality-metrics` 三库则叠加 crapper `--changed` 的 CRAP 分与 mutator 幸存者，没装明确反馈缺什么，不阻塞。
- 测试层：用户点名就按点名层过滤；没点名按缺口分析确定要覆盖的层（按判据选层，不默认全层）。按批次拆轮（每轮可独立交付、独立验证）；时间盒遵循 loop 的轮型上限，超时拆轮。
- 只看设计不落码（用户说「先看方案/别写测试」）：只产第 4~5 步的缺口清单、判层结论与补测设计（含三张对账矩阵），不落测试码。

## 6. 分轮设计与落码（按层加载 skill）

| 缺口层 | 加载 skill | 设计与落码要点 |
| --- | --- | --- |
| 后端单元 / 工具纯逻辑 | `autotest:pytest-unit-test` | 顶层 `unit_tests/`、suite/sub_suite、契约回归独立算期望、`pytest-cov` |
| 前端组件 / hooks / schema | `web:web-unit-test` | 先穷举 schema 边界（min-1/min/max/max+1、多字节、精度）再测绑定；覆盖率阈值按层 |
| 接口 / 业务行为 | `autotest:pytest-autotest` | 双入口（AC 映射 / 八步推导）；`case-design/api.md` 四类模板；字段契约三方对账；负向直调 AO |
| UI / E2E 页面流程 | `autotest:pytest-autotest` 的 ui.md 视图 | `case-design/ui.md` 场景矩阵 + 视觉 AC 一一映射；`ui.md` 工程结构节的 PO 四层与数据隔离；`environment-config.md` 的 UI 环境差异节 |
| BDD 多请求流程 | `autotest:pytest-autotest` 的 bdd.md 视图 | 先过适用边界，steps 薄胶水，e2e 默认屏蔽 |
| 视觉呈现 | `case-design/ui.md`「AC 分层与视觉层 AC 一一映射」+ 截图基线 | 语义断言优先；截图回归遮罩动态区；主观/像素级显式 manual |

落码纪律：

- 先设计后落码：每条缺口先给场景（AC ID / 约束 / 交互面来源 + 断言意图），再写实现；一条用例一个断言主题。
- 用例用标注引用 AC ID（`<story-id>-ac<n>`），只标本用例直接证明的 AC，标题与注释不写 AC ID；字段用例对照三方矩阵；视觉 AC 对照映射表。
- 复用项目既有 AO / Factory / Page Object / fixture，缺基建按对应 skill 模板补，不另起一套。
- 落码自验：Python `py_compile` + `pytest --collect-only`；前端 `vitest run <新落码用例文件>` / `playwright test --list`；需真栈的如实标依赖，不造假绿。自验只跑新落码/受影响用例，不全量跑。

## 7. 验证与验收

- 跑项目真实单测门（受影响单测批次：`mvn -pl ... -Dtest=...` / 受影响 `pytest` 路径 / `vitest related`），全量只在交付基线/公共契约/影响面不可判时。
- 跑项目真实接口门：接口/后端在跑，按受影响用例/marker。
- 前端跑受影响 vitest 用例与对应 E2E spec。
- 以上命令以项目真实 Gate 命令为准。
- 失败分类：断言失败 / 通信异常 / 服务没起 / 选器失效（UI）；改测试码自修 3 轮上限，仍红停下问用户，不放宽断言掩盖。
- 防退化门（按 `autotest:autotest-loop` SKILL.md「验收门防退化」节逐条自查）：每测试至少一个产出侧断言、无 mock 剧场、无凑行数形态、断言与实现不同源、AC 可追溯；资金/状态机/安全语义类做变异抽查。
- 覆盖率验收：再跑一次采集 → `round` → `diff --kind <unit|auto> --source <java|web> --last 2` 看类级/文件级 DELTA，不只看全局百分比；同源失配先重测不据此补测。
- 每轮用 `nexusops-autotest-loop-cli status` / `next` 复盘 summary：目标、缺口、判层、ROI 排队、落码清单、Gate 结果、覆盖率 DELTA、残余缺口与豁免理由；`next` 保留为下一轮待办。

## 8. 迭代与终止

- 第 3~7 步循环；轮数默认 1，用户点名多轮就按其指定的来。
- 终止四选一（同 loop）：达目标线 / 边际成本超限 / 剩余缺口逐条落入豁免台账且能回答「为什么不可达或不值得」 / suggest 与缺口队列只剩弱信号。不恋战、不刷行数。

## 产出

**对用户怎么说**：先说结论（补了哪些、覆盖率变化多少、还剩什么没补），再给测试文件与实跑结果，最后列残余缺口与待裁决项；用户可见文本不出现内部代号（Gate 编号、DELTA、脚本名、内部枚举），报告文件里可以保留。

补测报告 markdown，按以下顺序：

1. 范围与基线：目标模块、栈、本轮标识、采集到的覆盖率口径与数值（采不到写原因）。
2. 缺口清单：覆盖率缺口 + AC 缺口 + 字段三方对账不一致项 + 交互面缺口；逐条判层与优先级。
3. 补测设计与落码：按层列新增/修改的测试文件（相对项目根路径）、对应 AC/约束、断言意图。
4. 验证证据：单测与覆盖率检查的实跑命令与结果、覆盖率变化（类/文件级）、防退化自查。
5. 残余缺口：未补项、豁免台账（`file:line` + 理由）、人工验收项、待裁决（前后端/数据库不一致上抛）。
6. 规范自查：逐条列实际加载的 skill + 引用条目；未加载/缺失如实标注。
7. 待确认点：逐条「问题｜为什么需要决策｜建议（含推荐）｜回退」。

报告里的项目内路径一律相对项目根，禁绝对路径；凭据只引用 `project.local.yaml` 的 KEY，不写实际值。

## 红线

- 禁改生产代码、改 AC、写数据库（DB 断言只读）。
- 禁伪造覆盖率、伪造 Gate 结果、把「没测到」说成「没有问题」。
- 禁 UI 负向用例替代 API 负向验证；禁字段边界只测一侧。
- 禁视觉 AC 用「页面能打开」冒充 covered；manual 必须显式。
- 禁无断言用例、mock 剧场、同参数多 mock 变体凑行数。
- 禁默认 commit / push；用户明确要求时按项目提交规范做最小提交。
- 禁在报告/测试码写真实凭据或绝对路径。

## Checklist

- [ ] 项目上下文与真实 Gate 命令已读；缺失已标待确认。
- [ ] 依赖探测完成，缺失工具已报名字与安装方向。
- [ ] `nexusops-autotest-loop-cli init` 已跑，`config` 无缺项；kind / source 口径不混账。
- [ ] 能采的覆盖率已采集；采不到的写明原因，未伪造；`status` 的 `stale` 已核。
- [ ] 三路缺口盘点完成：AC 分层 + 视觉 AC 映射、字段三方对账、交互面清单。
- [ ] 每个缺口已判层并进 ROI 队列；超出本轮范围已记残余。
- [ ] 按层加载了对应 skill，先设计后落码，用例以标注引用 AC ID 且只标本用例直接证明的 AC。
- [ ] 单测门与接口门实跑、失败已分类、防退化门已过。
- [ ] 覆盖率 DELTA 已验证；summary 的 `current` / `next` 已更新。
- [ ] 残余缺口与 manual 项显式列出；未默认提交。
