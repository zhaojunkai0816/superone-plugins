# autotest 插件

自动化测试一体插件：**pytest 接口测试 + Playwright UI 自动化（场景设计 + 工程结构） + 测试设计与变异门 + autotest-loop 补测闭环与本地覆盖率 CLI** 四块能力整合。给写接口/UI 自动化测试、按覆盖率补测的开发与测试 agent 用；跨项目通用（规则真相源在本插件 references，不读项目本地 rules），项目特化由 agent 运行时 Grep 项目现状。

> **工具链强制**：Python 测试项目统一 **uv + ruff + pytest**，测试一律 `uv run pytest`；依赖/配置/迁移按项目工程标准执行。**禁**新项目用 poetry / pip / black / isort / flake8；存量项目必须迁移到 uv + ruff（迁移期可临时用旧命令，但列为阻塞项，不得作为终态）。

## 入口 command（手动触发）

| 入口 | 做什么 |
| --- | --- |
| `/autotest:gaps` | 覆盖率与缺口驱动的补测编排：读项目上下文与真实门禁命令 → 按栈采集覆盖率 → autotest-loop status/next/round → 缺口分层归因（后端单元/接口、前端组件/单元、UI/E2E、视觉）→ 调对应 skill 落码 → 跑项目单测门与接口门、过防退化门、diff 验收。 |

本入口只做编排；方法论、场景模板、断言纪律与分层判据全在下面各 skill。

## 四块能力

## 1. pytest 自动化测试（AO 四层 + lint hook）

**方法论与实操 skill**（`pytest-autotest` 是 hidden pytest 测试一体 skill——接口总纲 + 开发全流程 + 架构审查 + BDD 流程剧本 + UI 自动化，规则硬约束单一真相源在它的 references）：

| Skill | 用途 |
| --- | --- |
| `pytest-autotest` | pytest 测试一体（五合一）：接口方法论总纲 + 开发全流程 + 架构合规审查 + 多环境配置 + BDD 流程剧本（适用边界判定、`tests/bdd/` 唯一大本营、scenario/e2e 双 runner、scenario_context 跨步骤状态）+ UI 自动化（选器优先级、web-first 断言、用例隔离、flaky 自愈、PO 四层）；references 10 份按需读。 |
| `pytest-unit-test` | 基础设施单测（utils 纯逻辑）+ pytest-cov 覆盖率 |

**契约生成（OpenAPI 快照）**：

- 后端 `openapi.json` 快照入库，`autotest/scripts/gen_from_openapi.py` 生成 `generated/endpoints.py`（按路径资源段分组、按后端显式唯一 `operationId` 去分组前缀派生语义动作键，如 `Endpoints.USERS.DETAIL`）与 `generated/schema.py`（pydantic 模型）；`--check` 门禁挡过期生成物，生成物与快照、前端类型同提交。
- 请求模型（`*Request`）继承 `StrictApiModel`（`extra=forbid`），响应模型继承 `ApiModel`（`extra=ignore`）；负向探针用 `model_construct` 绕过本地约束。
- 端点与模型不进配置载体，禁手写接口镜像。

**多环境**：

- env-only 载体：`utils/env.py`（pydantic-settings `Env` 模型）、`.env.<env>`（gitignore，如 `.env.local` / `.env.dev`，该环境配置与凭据）、`.env`（gitignore，可选公共底稿）、`.env.example`（入 git，键清单模板）。
- 优先级：进程环境 > `.env` > `.env.<env>` > 字段默认值；环境经 `TEST_ENV` / `--env` 选出，未知环境 fail fast。
- 不设能力开关：写操作 / DB 断言 / E2E 常开覆盖；环境缺前置条件时 fixture 直接失败，不静默 skip。
- 受保护环境（如 prod）只读配置 + 显式授权；Allure 报告带 `environment.properties`。
- 结构化非密测试数据（账号池角色表 / 基线 ID / 数据集）放 `data/*.json`，pydantic 校验；凭据只走 `.env` / CI。
- 完整规则见 `pytest-autotest` 的 references/environment-config.md。

**PostToolUse lint hook + Stop 收尾复查**（Edit/Write 落盘 `.py` 后即时查 13 条接口测试专项规则）：

- `nexusops-host` 调 **`nexusops-plugins` 引擎**（栈 `pytest`，规则由项目 `nexusops.preset` 自动加载）；红线 exit 2 + stderr。
- 轮次收尾复查未提交改动：B → `decision: block` 一次；W 只由 PostToolUse 报，Stop 不重复。
- `nexusops-host` 随团队 CLI 分发（Node 24+）；缺失按 `PYTEST_LINT_FAILURE_MODE`（open 静默 / strict 拦截）。
- **格式化/通用 lint 归 L2（uv + ruff + pytest）；Uncle Bob 三件套等度量归 L3**。
- 规则总表 `nexusops-plugins list`。
- **SessionStart 健康探测 + 测试伴随提醒**：会话启动探测 nexusops-host / Node 是否就绪（缺失一次性提示，门禁不假绿）；pytest 栈下 PostToolUse 改实现代码而本会话未动测试时提醒补测（会话内一次、不阻断；playwright 栈不启用）。
- **测试结果摘要**：`PostToolUse(Bash/PowerShell)` 经 `nexusops-host signal` 解析 pytest / npm·pnpm·yarn test / vitest 输出，注入一行通过/失败摘要并写 hook 观测流水；命令不匹配或解析不到计数时静默跳过。

| 规则 ID | 规则 | 档 |
| --- | --- | --- |
| pytest-allure-annotations | Allure 注解完备性（AST）+ 文件内 id 重复（API 测试要求 title/severity/id；单测要求 title） | ERROR |
| pytest-allure-label-mixing | API 测试与单测标签混用 | ERROR |
| pytest-allure-hardcoded-label | Epic/Feature/Tag 硬编码字符串 | ERROR |
| pytest-ao-layer | AO 层红线（model_dump / check_* 软断言 / TestContext / 依赖 Service） | ERROR |
| pytest-service-soft-assert | Service 层禁 `check_*` 软断言（须 require_* 硬断言） | ERROR |
| pytest-service-raw-request | Service 层禁手搓 Request（须走 Factory build_*） | ERROR |
| pytest-service-api-client | Service 层禁直接用 api_client（必须经 AO） | ERROR |
| pytest-handwritten-attach | 手写 allure.attach（走项目 attach 工具） | ERROR |
| pytest-http-code-success | 接口/服务层 `status_code == 200` 判成功（业务码非 HTTP 码；单测假 Response 按路径排除） | ERROR |
| pytest-hyphen-test-dir | 测试目录含连字符（须 snake_case，改到即迁） | ERROR |
| pytest-bare-pydantic-model | Model 层裸 pydantic BaseModel（须继承项目统一基类） | ERROR |
| pytest-faker-direct-import | Factory 层直接 import faker（须走项目 Fake 封装） | ERROR |
| pytest-raw-assert | `tests/` / `services/` 裸 `assert`（须 `ResponseChecker` / `require_*` / `check_*`；纯逻辑自检须注释） | ERROR |

规则 ID 全局唯一（`pytest-<规则名>`），输出与代码注释都用它；规则源码与台账随预设仓 `nexusops-claude-plugins-preset` 维护（`docs/rules/pytest/`），项目 `nexusops.preset` 开启后 CLI 自动加载。规则以全拼 ID 引用。

档位判据：本插件全部规则为 **ERROR 拦截**（exit 2 反馈给 Claude 即时修复，非阻塞）；WARN 提醒档只保留给「检测本身无法确定性判定」的启发式规则，不用于给存量/项目现状开豁免。手动全量扫描：`nexusops-plugins lint <file.py|dir>`（可选 `--stack pytest` 收窄；退出码 0=干净、1=有 ERROR 拦截）。

消费侧圈范围：pytest 栈定位是接口测试专项，建议项目根配 `project.yaml` 的 `nexusops.rules.lint.scan_paths.pytest` 圈定测试工程目录（全仓扫时杂散 .py 会进检查面，规则自带 tests/services 目录段 scope 兜底）；手动全量加 `--respect-gitignore`（按 .gitignore 过滤构建产物噪声），圈范围配置失效跑 `nexusops-plugins lint --changed` 看命中范围是否符合预期。

## 2. Playwright UI 自动化

`pytest-autotest` 的 ui.md 视图 + `with_server.py`：UI 测试（写/设计场景自动加载）已扩为**场景设计 → 用例落码 → 工程化**一体：

- **场景设计**（`references/case-design/ui.md`）：AC 分层追溯 + **视觉层 AC 逐条映射到可观察断言**（可见/禁用/文案/aria/布局/浮层/响应式，无法自动化的显式标 manual）+ 交互面清单 + 正/负/边界/状态/权限/空加载错误/并发场景矩阵 + 覆盖率缺口归因补测。
- **字段契约三方一致性**（`references/case-design/field-contract.md`）：前端表单规则 × 后端校验注解 × DB 约束逐字段对账，判定前端严 / 后端严 / DB 严 / 缺失；UI 负向只在「前端可绕过、后端必须拒绝」的安全边界与 API 直调负向成对；覆盖多字节长度、精度、时区、唯一索引等边界口径。
- **工程结构**（`references/ui-runtime.md` 的「工程结构」节）：目录镜像需求层级、Page/Flow/Factory/API 四层、fixtures 与数据隔离、network mock 边界、并行分片、trace/screenshot/video 报告留存。
- **多环境**（`references/environment-config.md` 的「UI / E2E 环境差异」节）：baseURL 注入、账号池与 storageState 按环境隔离、受保护环境禁写。
- **落码方法论**：稳健选器（role > label > test-id > css）/ web-first 断言（禁 fixed sleep）/ 自动等待 / 用例隔离 / flaky 排查 / 失败分类 / 选器失效自愈 / 登录页 fresh context / strict mode 多元素匹配；本地应用验证（`scripts/with_server.py` 前后端多服务器编排 + 侦察-行动 + networkidle 陷阱）。

`scripts/with_server.py`：起服务 → 等端口就绪 → 跑命令 → 统一清理的编排脚本，写 E2E 时把被测服务包起来；skill 内有路径解析说明（先 `--help` 当黑盒用）。

**PostToolUse lint hook + Stop 收尾复查（UI 定位纪律）**（与 pytest 栈同款装配：Edit/Write 落盘后即时查 6 条定位纪律规则）：

- `nexusops-host` 调 **`nexusops-plugins` 引擎**（栈 `playwright`，规则由项目 `nexusops.preset` 自动加载）；红线 exit 2 + stderr。
- Stop 复查只拦 ERROR。
- `nexusops-host` 缺失/旧版按 `PLAYWRIGHT_LINT_FAILURE_MODE`（open 默认静默 / strict 拦截）。
- 规范真相源在 `pytest-autotest` 的 `references/ui-runtime.md`「选器优先级」（role > label > test-id > css + 禁用清单）。
- 规则总表 `nexusops-plugins list`。

| 规则 ID | 规则 | 档 |
| --- | --- | --- |
| playwright-locator-dom-position | 选择器内 `:nth-child` / `:nth-of-type`；`.nth()` 位置取元素（定位器链 / 定位器变量单实参） | ERROR |
| playwright-locator-xpath | xpath 定位（`//` / `(//` / `xpath=` 前缀） | ERROR |
| playwright-locator-legacy-handle | ElementHandle 旧 API（`page.$` / `$$` / `$eval` / `$$eval` / `$x`，绕过自动等待） | ERROR |
| playwright-testid-bare-selector | `locator('[data-testid=…]')` 裸属性选择器（改 `getByTestId`） | ERROR |
| playwright-locator-dynamic-selector | 选择器串内模板插值 `${}` / 字符串 `+` 相加（动态 class/id 信号） | ERROR |
| playwright-locator-css-fallback | CSS 类选择器兜底（优先 role/testid；可用性机器不可判定故 WARN 提醒不拦） | WARN |

- 模式全部锚定 Playwright API 面（`locator(` / `getBy*(` 实参、`page.$` 系成员、`.nth(` 接收链），不限文件名作用域。
- 消费侧圈范围：建议项目根配 `project.yaml` 的 `nexusops.rules.lint.scan_paths.playwright` 圈定 e2e 目录收窄检查面。
- 手动全量：`nexusops-plugins lint <路径>`（台账随预设仓 `docs/rules/playwright/locator-discipline.md`）。

## 3. autotest-loop 补测闭环与覆盖率 CLI

覆盖率驱动的自动化补测循环：看当前覆盖率 → 按优先级写/改自动化测试 → 再跑再量。

```text
status → next → 写测试 → round unit / round auto → diff --last 2 → next
```

- **`.autotest-loop/summary.json`**（被测仓根）：过程记录，只存当前四格覆盖率、用例数、下一轮待办与历史摘要；默认不存 classes / lines 明细，`round --keep-detail` 才写单轮明细。
- **两个维度**：`kind` = `unit` / `auto`；`source` = `java` / `web`。一次 `round auto` 可同时产出前后端，两者分开算、禁止互相 diff。
- **配置**：项目根 `project.yaml` 的 `nexusops.autotest_loop` 分节（`unit` / `auto` 各挂 `java` / `web`，`tests` 指向测试报告）；项目名读 `nexusops.project.name`。CLI 统一解析，插件不解析 YAML。
- **ROI 简规**：未覆盖行多 / 公共路径 / 改一处踩一片优先；防御分支、生成代码、死代码延后；成效看类/方法 missed↓（`diff`），不盯全局行 %。
- **硬约束**：`.exec` 与 `classfiles` 必须同一次构建；suggest 不写代码；默认排除 mismatch（失配靠同源重测）。

**覆盖率驾驶舱**由项目级驾驶舱提供（只读）。autotest-loop 不提供 `open` / `serve`。

**本地覆盖率 CLI** `nexusops-autotest-loop-cli`（AI 优先，默认 JSON 输出，需 JRE 8+）：

- 命令：`init` / `status` / `next` / `round unit|auto` / `diff` / `trend` / `analyze` / `suggest` / `config` / `doctor`。
- 失败输出结构化 `error`（`code` / `hint` / `next`），不交互。
- 配置走 `project.yaml` 的 `nexusops.autotest_loop` 分节；`AUTOTEST_LOOP_WORKSPACE` / `AUTOTEST_LOOP_BIN` / `AUTOTEST_LOOP_ROOT` 可覆盖。

```bash
nexusops-autotest-loop-cli config
nexusops-autotest-loop-cli status
nexusops-autotest-loop-cli next --top 10
nexusops-autotest-loop-cli round auto
nexusops-autotest-loop-cli diff --kind auto --source java --last 2
```

## 4. test-design 测试设计与变异门

编码前产测试设计、验收时做变异验证的方法论唯一真相源（skill：`test-design`）：

- **test-design.md 六节**：AC 层矩阵、结果锚点证据映射、交互面清单、字段三方对账、状态转移矩阵、文案断言；每行状态 + 断言意图 + AC ID。
- **结果锚点**：核心链路的产物与消费方、证据类型、可破坏点由设计侧给出；本 skill 映射到证据断言与原产物读取方式。
- **AC 样例变异门两类变异**：样例值变异（改输入/期望）+ 结果变异（码置坏 / 文件截断 / 写后读回旧值 / 回执拒绝），样例落 `tests/mutation/examples/`，runner 落 `tests/mutation/runner/`。
- **两个指标**：变异覆盖率（有变异的锚点 / 应变异锚点）与变异检出率（被杀死 / 已执行），分开报、不合并。
- **执行器**：`nexusops-autotest ac|scenario|ac-mutation`（公共 CLI，随团队 CLI 安装）；runner 模板在本 skill [`assets/test_ac_mutation.py`](skills/test-design/assets/test_ac_mutation.py)。默认测试套件只跑基准样例，变异跑批是独立 CI meta-test。
- 本 skill 只管测试资产变异。

## 安装与启用

```text
/plugin install autotest@nexusops-plugins --scope project
```

- **项目级启用**：本插件带 PostToolUse lint hook，用户级全局开会在所有项目触发；项目 `.claude/settings.json` 的 `true` 只声明启用，每台机器仍需 `--scope project` 安装一次。
- 更新：`/plugin marketplace update` 后重启会话。
- 覆盖率 CLI 走团队 CLI 包一条渠道：`npm i -g @nexusops/plugins-autotest-loop`（命令名仍是 `nexusops-autotest-loop-cli`；jar 随包分发，`AUTOTEST_LOOP_BIN` / `project.local.yaml` 可覆盖 jar 路径）；每台机器装一次，`/project-workspace` 环境体检核在位。
- CLI 命令统一 `nexusops-autotest-loop-cli`（裸命令优先，缺失按 skill 装机指引补装）。
- AC 追溯与变异门执行器是公共 CLI `nexusops-autotest`（`command -v nexusops-autotest` 自检；缺失时测试设计 / 变异门 显式报安装指引，不静默放行）。

## 目录结构

```text
plugins/autotest/
├── hooks/
│   ├── hooks.json                   # PostToolUse / Stop lint hook 注册
│   └── scripts/                     # 通用宿主 launcher nexusops-host.sh（协议互译在 nexusops-host）+ test-signal.sh（测试摘要入口，调 nexusops-host signal）
├── scripts/with_server.py           # 本地多服务器编排（pytest-autotest ui.md 视图配套）
└── skills/
    ├── pytest-autotest/             # pytest 测试一体：接口+开发+审查+多环境+契约生成+BDD 剧本+UI 自动化（references 10 份：dev-workflow / bdd / ui-runtime / architecture / assertion-rules / allure-rules / environment-config / case-design（api/ui/field-contract）；assets/env.py + assert_utils.py）
    ├── pytest-unit-test/            # utils 单测 + pytest-cov
    ├── autotest-loop/               # 补测闭环与覆盖率 CLI 方法论（references）
    └── test-design/                 # 测试设计与变异门方法论（六节结构 + 结果锚点 + AC 样例变异门两类变异；references/ac-example-mutation.md；assets/test_ac_mutation.py runner 模板）
```

## 职责

- 覆盖率**分析/补测**（闭环 / CLI / 网页驾驶舱）
- 接口测试 / UI 测试 / BDD / 后端基础设施单测
- 测试设计与变异门
