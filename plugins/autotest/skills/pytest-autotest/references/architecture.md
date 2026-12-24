# 架构与目录规则（AO 四层 · Model 建模 · 测试目录组织）

> 本篇是「必须 / 禁止」，做法查 [dev-workflow.md](dev-workflow.md)，审查清单查本篇「architecture-review」节。

> 工程骨架：可直接渲染模板库 `autotest` 条目（AO 基类 / conftest / 多环境配置 / 冒烟首例），本文件保留结构与建模规则。

> 基建类名约定：下文 `BaseAO` / `BaseFactory` / `JavaBaseModel` / `TestContext` / `to_payload()` / `ApiResult` 等均为项目基建示例名，各项目按等价基建替换，agent 运行时 Grep 项目现有工程确认实际类名与路径，不假设项目有某个类。

## AO 四层边界（硬约束）

一次请求的生命周期：`Test → Service → AO → APIClient → 项目响应包装类`，跨步骤状态走项目测试上下文（示例名 `TestContext`）。

| 层 | 目录 | 职责 | 一句话 |
| --- | --- | --- | --- |
| AO | `ao/<backend>/` | 纯 HTTP 通信 | 一个 Controller 一个 AO，只发请求 |
| Service | `services/` | 业务编排 | 从 context 取参 → Factory 构造 → AO 发请求 → 断言 → 写回 context |
| Factory | `data/factories/<backend>/` | 纯数据构建 | 注入 Fake，纯函数构造 Request，无副作用 |
| Model | `generated/`（生成）+ `models/`（基类/助手） | 类型契约 | OpenAPI 生成模型继承项目 Model 基类，Request/Response 分离（细则见「Model 层建模规范」） |

> 多后端项目按后端分 `ao/<backend>/` 子目录，backend 名按项目实际（Grep 项目 `ao/` 目录现状确认），每层文件同名便于 grep（如 `user_ao.py` / `user_service.py` / `user_factory.py` / `user.py`）。

### AO 层（纯通信）

- 继承项目 AO 基类（若有，如 `BaseAO`），一个 Controller 一个 AO。
- 只用基类 HTTP 方法（`_get` / `_post`；接口只允许 GET / POST，禁 PUT / PATCH / DELETE）发请求。
- 序列化一律走项目 Model 序列化方法（若有，如 `to_payload()`），禁裸 `model_dump()`（不带 alias、不排除 None，后端收到脏字段）。
- 禁止业务逻辑（`if response.code == 0: ...` 属于 Service/Test，不属于 AO）。
- 禁止触碰测试上下文（AO 不知道业务上下文）。
- 禁止依赖 Service（依赖单向：Service → AO）。
- 端点经项目端点常量 / 基类方法取（若有，如 `self._get_endpoint(Endpoints.X)`，或 OpenAPI 生成的 `generated/endpoints.py`），禁魔法字符串。
- docstring / 注释写业务意图（「查询用户目录」），不复制端点路径与 HTTP 方法：路径真相源是端点常量，写进注释即双真相源，改接口必漏改其一。
- 端点全路径/统一前缀的约定按项目实际：有 OpenAPI 生成物的项目路径已是全路径（含 `/api` 等前缀），AO 不再拼前缀；无生成物的项目按既有约定，Grep 现状确认，勿凭经验假设。

### Service 层（业务编排）

- 构造注入 `AO` + `Factory`，禁止直接注入底层 HTTP 客户端（绕过 AO）。
- 业务参数从项目测试上下文取（示例 `test_context.get_or_raise(CtxKeys.X)`）。
- 成功后硬断言（项目断言工具，示例 `assert_api_result_success` / `require_success`，Fail-Fast），返回业务数据（dict / model）。
- 禁止把响应包装类整个抛给上层。
- 禁用 `status_code == 200` 判成功，成功判定走项目响应包装类 `is_success`（业务码非 HTTP 码）。
- 结果写回测试上下文供后续步骤用。
- 禁止持有 Fake（`self._fake` 是反模式，数据构建是 Factory 的事）。
- 禁止手搓 `XxxRequest(...)`，必须用 Factory 的 `build_*`。
- 跨步骤编排涉及多 Service 时靠 fixture 装配，禁止 Service 之间循环依赖。

### Factory 层（纯数据构建器）

- 继承项目 Factory 基类（若有，如 `BaseFactory`），构造注入项目 Fake 封装（若有，如 `utils/fake.py` 的 `Fake`）。
- 禁止 `from faker import Faker` 直接用，统一走项目 Fake 封装（唯一性 / 业务码生成）。
- 项目还没有 Fake 封装时先建封装，Factory 只消费。
- 纯函数：无网络、无副作用、不接 `context` 参数。
- 方法名 `build_*`，必填参数显式列出，可选参数走 `**overrides`。

### Model 层（类型契约，细则见「Model 层建模规范」）

- 有 OpenAPI 快照时，DTO 由 `scripts/gen_from_openapi.py` 生成到 `generated/schema.py`，生成物禁手改；`models/common.py` 只留基类、统一信封泛型与序列化助手（如 `to_payload()` / `to_multipart_fields()`）。
- 手写 Model（无 OpenAPI 时）继承项目 Model 基类（若有，如 `JavaBaseModel`，统一 alias 转换 + `extra="ignore"`）。
- 禁止裸 `pydantic.BaseModel`，项目未建基类时先补基类再写 Model。
- Request / Response 分离、标量 `data` 直接用项目响应包装类泛型（细则见「Model 层建模规范」规则三）；生成模型带服务端约束，负向探针显式绕过（`model_construct`）。

### 依赖方向（单向无循环）

```
Service → AO + Factory
AO      → AO 基类 + Endpoints（生成常量）+ Model
Factory → Fake + Model（生成模型或手写基类）
```

- 禁止反向依赖（AO 依赖 Service、Factory 依赖 AO 等）。
- 禁止循环依赖，跨 Service 需求抽第三方 Service 或在 fixture 层装配。

## Checklist（提交前）

- [ ] AO 只发请求，无业务逻辑、无 context、无裸 `model_dump`。
- [ ] Service 经 AO + Factory，不碰底层客户端、不持 Fake、不手搓 Request。
- [ ] Factory 纯函数，注入项目 Fake，方法名 `build_*`。
- [ ] Model 继承项目 Model 基类，Request/Response 分离。
- [ ] 依赖单向无环，端点走项目端点常量（有 OpenAPI 快照时引用 `generated/endpoints.py`，生成物与快照一致）。
- [ ] 成功判定用项目响应包装类 `is_success`（业务码），不是 HTTP 200。

## Model 层建模规范

### 生成优先（有 OpenAPI 快照时）

- 契约快照 `openapi.json` 入库，生成器 `scripts/gen_from_openapi.py` 产出 `generated/endpoints.py` + `generated/schema.py`；`--check` 进 CI 门禁，生成物与快照、前端类型同一提交。
- 端点命名按路径资源段分组、按 `operationId` 去分组前缀派生语义动作键（如 `usersDetail` → `Endpoints.USERS.DETAIL`），路径含前缀；缺 `operationId`、前缀与路径资源不匹配或撞名生成器报错；AO 不再拼前缀。
- schema 名以 `Request` 结尾的生成模型继承 `StrictApiModel`（`extra=forbid`），响应模型继承 `ApiModel`（`extra=ignore`）。
- 生成模型带服务端校验约束（`min_length` / `pattern` / 枚举）：正向构造 / 校验；负向探针用 `Model.model_construct(...)` 绕过本地校验，提交由服务端裁决。
- 生成模型无业务方法：序列化统一走 `models/common.py` 的助手（`to_payload()` = `by_alias` + `exclude_none`；`to_multipart_fields()` 处理 multipart 文本字段）。
- 生成物禁手改；spec 未暴露的 `@Hidden` 接口进手写补充常量并注明原因。
- 无 OpenAPI 快照的项目按下文手写规则建模。

### 核心原则：不顺着后端烂设计

- Model 是接口契约，不是后端实体表的镜像，只建模「后端校验链路真正会读取的字段」。
- 判断字段是否要建：grep 后端 Controller → Service → 校验链里的 `getXxx()` 读操作，`setXxx(null)` / 自动填充的字段不建。
- 宁可少建（靠基类 `extra="ignore"` 兜底多余响应字段），不要把整个实体搬进来。

### 文件组织约定

- 有生成物：`generated/schema.py`（DTO，生成）+ `models/common.py`（基类、统一信封、序列化助手）。
- 无生成物：`models/<name>.py`（业务模型）+ `models/common.py`（基类与响应包装类所在，示例布局，按项目实际）。
- 同一实体的 Request + Response 放同一文件，便于对照。
- 命名后缀 `XxxRequest` / `XxxResponse`，禁止用一个类既当请求又当响应。

### 规则一：干净的请求模型

- 只含后端真正校验/读取的入参字段。
- 必填 `Field(..., description=...)`，可选 `Field(None, ...)`。
- 字段名 `snake_case`，靠项目基类的 `alias_generator=to_camel` 自动转 camelCase，禁手写 camelCase 字段名。

### 规则二：响应模型 extra=ignore 兜底

- 响应模型依赖项目基类的 `extra="ignore"` 兜底后端新增字段，不要过度裁剪。
- 唯一硬约束：禁止把 request 的入参字段混进 response 模型。

### 规则三：Request / Response 分离命名

- 即便后端 Java 用一个类复用（如某个 `QO` / `VO`），测试侧也要拆成 `XxxRequest` / `XxxResponse`。
- 标量 `data`（bool / int / str）直接用项目响应包装类泛型（示例 `ApiResult[T]`），禁为它造空 `XxxResponse`。

### 规则四：序列化只发干净字段

- AO 发请求一律走项目 Model 序列化方法（示例 `to_payload()` = `model_dump(by_alias=True, exclude_none=True)` + 枚举转值）。
- 禁故意塞 `None` 字段再靠 `exclude_none` 过滤，不传就别建。

### 规则五：必填 / 可选 Field

- 必填：`Field(..., description="xxx")`（缺失即校验失败）。
- 可选：`Field(None, description="xxx")`。
- 禁止裸 `x: str`（无默认值 = 必填但无 description，IDE / 报告不友好）。

### 规则六：校验分组（后端 jakarta.validation groups）

后端用 `@Valid` + groups 时，测试侧按组拆：

- 私有基类 `_XxxRequestBase`：所有字段设为可选（`Field(None)`），不在 `__all__`。
- 每个要测的分组建子类 `XxxRequestFor<Group>`：把该组必填字段重声明为 `Field(...)`。
- 只为会测到的组建子类，不要全建。

### 规则七：命名与注释

- 类 docstring 写明「参照后端 `XxxController.yyy` 链路」与有意省略了哪些字段及省略原因。
- 枚举字段用 `code + label` 双字段（项目已有枚举建模约定的，以项目现状为准），DB/JSON 用 code。

## 测试目录组织（tests/ 镜像 requirements + marker 体系）

> 本节是目录结构与 marker 体系的唯一真相源，BDD 写法细节见 [bdd.md](bdd.md)。Allure 标签同名纪律见 [allure-rules.md](allure-rules.md) 规则一。

### 目录结构：story 级两轮（api/ui）+ BDD 唯一大本营（bdd/）

测试目录镜像 requirements 的 epic-feature 结构，不按后端（如 platform / test）分。story 级用例按轮次分 `api/` `ui/`，BDD 全部集中 `tests/bdd/` 单一大本营：

```text
tests/
├── epic_<english_snake>/            ← 第 1 层：对应 requirements 的 epic（kebab→snake）
│   └── feature_<english_snake>/     ← 第 2 层：对应 requirements 的 feature
│       ├── api/                     ← 接口轮用例（目录自动打 api 标）
│       │   └── test_<动作或场景>.py   ← 单接口 + 跨接口 pytest 编排（流程场景另手挂 scenario 标）
│       └── ui/                      ← UI 轮用例（目录自动打 ui 标，PO 模式）
│           └── test_<页面动作>.py
└── bdd/                             ← ★ BDD 唯一大本营（业务语言，形态无关）
    ├── conftest.py                  ← steps 收编 star-import + scenario_context（BDD 全域唯一）
    ├── features/                    ← 唯一 Gherkin 池（剧本按业务流程命名，不分 api/ui 形态）
    │   └── <域>_<流程>.feature
    ├── steps/                       ← 共享步骤库：层级 × 业务域
    │   ├── common/<数据,db>_steps.py
    │   ├── api/<域>_steps.py        ← 走 AO/Service（薄胶水）
    │   └── ui/<域>_steps.py         ← 走 pages/ PO
    ├── scenario/                    ← 接口驱动 runner（pytestmark = api + scenario）
    │   └── test_<流程>.py           ← scenarios("../features/<流程>.feature") 绑定
    └── e2e/                         ← 页面驱动 runner（pytestmark = ui + e2e，默认屏蔽）
        └── test_<流程>.py
```

- requirements 用 kebab（文档惯例），测试侧是其 kebab→snake 映射，二者 1:1 对应、仅分隔符不同。
- story 级用例（单接口正负边界、页面动作）进 epic/feature 的 `api/` `ui/`。
- 业务流程场景（跨接口编排、有业务叙事）一律 Gherkin 化进 `bdd/features/` 由 runner 绑定执行，BDD 不散落 feature 内。
- 存量 feature 内 `scenario/` 子目录迁移：讲得出业务故事的迁 `bdd/features/` Gherkin 化，讲不了的降 `api/` pytest 编排（历史项目整体布局遵循现状，新工程一律 bdd/ 大本营）。
- 同一流程两种形态的分工：接口驱动流程走 `bdd/scenario/` runner，页面级真 e2e（从 UI 出发、依赖完整前后端栈）走 `bdd/e2e/` runner。
- 两者共用同一 features 池与同一套 steps，形态只体现在 runner 与 steps（api 步走 AO/Service、ui 步走 pages/ PO），剧本是业务语言不分形态。

### 命名卡片

- 目录一律 snake_case、不用连字符：Python 合法包名，可放 `__init__.py`、可建模块级 `conftest.py`。
- epic 文件夹 `epic_<english_snake>`：对应 requirements 的 epic（如 requirements `epic-workspace-management` → tests `epic_workspace_management`），一个 epic 一个顶层文件夹。
- feature 文件夹 `feature_<english_snake>`：对应 requirements 的 feature，一个 feature 一个子文件夹，不带序号。
- 各级目录放空 `__init__.py`（包化），缺了会导致 pytest 收集 / import 异常。
- 需要 feature 级 fixture / hook 时在该 feature 建子目录级 `conftest.py`。
- api/（接口轮）：一个接口（或一组紧密动作）一个文件，跨接口 pytest 编排（越权矩阵 / 断言密集 / 数据驱动等不适用 BDD 的）也放这里，另手挂 `pytest.mark.scenario`。
- ui/（UI 轮）：PO 模式页面用例，page object 归位按项目现状（agent Grep 确认），本规则不约束 pages/ 位置。
- bdd/features/：一个业务流程一个 `.feature`，业务语言命名（`<域>_<流程>.feature`），不按 api/ui 形态分目录。
- bdd/steps/ 按「层级 × 业务域」两维组织：`common/`（形态无关）、`api/`（走 AO/Service）、`ui/`（走 pages/ PO），域文件如 `auth_steps.py` / `user_steps.py`。
- bdd/scenario/ 与 bdd/e2e/：runner 目录，`test_<流程>.py` 与所绑定的 `features/<流程>.feature` 同名 1:1。

### marker 五件套（注册 + 打标）

| marker | 语义 | 打标方式 |
| --- | --- | --- |
| `smoke` | 核心冒烟（服务连通 + 统一响应契约），本地/CI 第一时间跑（`-m smoke`） | 手挂 / Gherkin `@smoke` tag 自动 |
| `scenario` | 业务场景/流程用例（跨接口编排与 BDD 流程） | Gherkin `@scenario` tag 自动 / pytest 编排手挂 |
| `e2e` | 跨端端到端（页面级真 e2e，从 UI 出发依赖完整前后端栈），默认不跑，显式 `-m e2e` | `bdd/e2e/` runner pytestmark |
| `api` | 接口轮用例（单接口 + BDD 场景） | 目录路径自动打标 |
| `ui` | UI 轮用例（PO 页面用例 + 页面级 e2e） | 目录路径自动打标 |

打标三机制各司其职，禁混用：

- 路径自动打标（api/ui）：根 conftest 按路径段打，轮次目录量大免手挂：

```python
# 根 conftest.py
def pytest_collection_modifyitems(config, items):
    for item in items:
        rel = str(item.fspath)
        if "/api/" in rel:
            item.add_marker(pytest.mark.api)
        if "/ui/" in rel:
            item.add_marker(pytest.mark.ui)
```

- Gherkin tag 自动（scenario / smoke）：feature 顶部 `@scenario` → 全场景挂 scenario 标，`@smoke` → smoke 标（机制见 [bdd.md](bdd.md)）。
- runner pytestmark 自报形态：scenario runner 挂 `[pytest.mark.api, pytest.mark.scenario, ...allure]`，e2e runner 挂 `[pytest.mark.ui, pytest.mark.e2e, ...allure]`。
- runner 的形态标与 Gherkin tag 自动打的 scenario 标同件不冲突。

pyproject 配置样板（五 marker 全注册 + e2e 默认屏蔽）：

```toml
[tool.pytest.ini_options]
markers = [
    "smoke: 核心冒烟(服务连通+统一响应契约),本地/CI 第一时间跑",
    "scenario: 业务场景/流程用例(跨接口编排与 BDD 流程)",
    "e2e: 跨端端到端(页面级真 e2e,默认不跑,显式 -m e2e)",
    "api: 接口轮用例(单接口 + BDD 场景,目录路径自动打标)",
    "ui: UI 轮用例(PO 页面用例 + 页面级 e2e,目录路径自动打标)",
]
addopts = "-m 'not e2e'"   # e2e 默认屏蔽；显式 -m e2e 才跑页面级真 e2e
```

- 跑法口径：本地/CI 第一时间 `-m smoke` 冒烟 → 默认全量（api + ui + scenario）→ 发版/联调窗口显式 `-m e2e`。

### AO 四层是跨 epic 共享基建，不搬进 epic

AO 四层（`ao/` / `services/` / `data/factories/` / `models/`）是跨 epic 共享的测试基建，留在测试仓根、不搬进 epic/feature，只有 `tests/` 按业务结构重组。

```
<测试仓>/
├── ao/<backend>/          ← 跨 epic 共享
├── services/              ← 跨 epic 共享
├── data/factories/<backend>/  ← 跨 epic 共享
├── models/                ← 跨 epic 共享
└── tests/epic_*/feature_*/      ← 按业务结构
```

### conftest 分层

| conftest 位置 | scope | 放什么 |
| --- | --- | --- |
| 项目根 conftest | session | 登录 fixture、测试上下文、APIClient、端点常量引用（生成物免扁平化）、环境解析（`utils/env.py` → `env` / `base_url`）、api/ui 路径自动打标 hook |
| `tests/bdd/conftest.py` | function | BDD 全域唯一：steps 收编 star-import、`scenario_context` fixture |
| feature 子目录 conftest（按需） | function/class | 该 feature 专用的 fixture / hook |

- session 级共享（登录令牌、客户端）放根 conftest，禁止在 epic/feature conftest 重复定义 session 级登录（污染共享令牌）。
- 多环境解析（`TEST_ENV` → `.env.<env>` + `.env`）唯一收口在 `utils/env.py`，根 conftest 只装配 `env` / `base_url` fixture，epic/feature conftest 不重复解析环境，规则见 [environment-config.md](environment-config.md)。
- 多后端客户端由根 conftest 统一注入各 AO。
- steps 收编：step fixture 注册在定义模块 globals（`pytestbdd_stepdef_*` 名，源码机制见 [bdd.md](bdd.md)），runner 测试要看见就得进可见域。
  - `tests/bdd/conftest.py` 里 star-import 全部 steps 模块（`from steps.api.auth_steps import *`），对 `bdd/` 子树全场景可见。
  - 新建 steps 模块必须同步加 import，漏了即 `StepDefinitionNotFoundError`。
  - steps 模块禁定义 `__all__`（截断 star-import）。
  - 同文本 step 跨模块按 import 顺序静默覆盖，写同文本新语义前先查 `bdd/steps/` 既有定义。
- scenario_context 唯一收口在 `tests/bdd/conftest.py`（项目 pytest 包已提供同名 plugin fixture 的以包为准，agent Grep 确认），禁多处重复定义。

## Checklist（搭目录 / 提交前）

- [ ] epic/feature 两层镜像 requirements（kebab→snake），story 级只分 api/ui 两轮。
- [ ] BDD 全在 tests/bdd/：features 唯一池 + steps 层级×域 + 双 runner，feature 内无 scenario/ 子目录。
- [ ] pyproject：五 marker 全注册 + addopts `-m 'not e2e'`。
- [ ] 根 conftest 有 `env` + `base_url` + api/ui 路径自动打标 hook，bdd/conftest 有 steps star-import 收编且 scenario_context 唯一。
- [ ] runner 与 feature 1:1 同名绑定，pytestmark 自报形态（scenario=api+scenario，e2e=ui+e2e）。
- [ ] `pytest --collect-only -q` 场景全收集，`-m smoke` / `-m e2e` 过滤符合预期。

## architecture-review —— AO 四层架构合规审查（审查形态）

按表逐项审查（信号 → 验证 → 失败症状），模板照 [dev-workflow.md](dev-workflow.md) 抄，规则红线详见本篇「AO 四层边界（硬约束）」。

### 分级约定

- P0（必须改）：跨层红线，依赖成环、层纯度被破（AO 写业务 / Service 直连客户端等），不拆会污染整条链路。
- P1（提醒改）：约定偏离，没用项目基类 / 工具、命名不符、序列化方式错，项目采用前提下的团队约定。
- P2（建议）：可读性 / 完备性，docstring、title 细节，review 建议不强拦。

### 审查流程（4 步）

1. 定位层：先判断被审文件属于 Model / AO / Factory / Service / Fixture 哪一层（看目录）。
2. 逐项过清单：按各层表逐条验证，记录命中的级别。
3. 查反模式：逐条对照本篇「AO 四层边界（硬约束）」的跨层红线表。
4. 跨层一致性：依赖方向、命名、Allure 标签是否贯通。

### Model 层审查

| 级 | 信号 | 验证 | 失败症状 |
| --- | --- | --- | --- |
| P0 | 生成物纪律 | `generated/` 目录文件头标生成、`--check` 通过，无手改痕迹 | 手改生成物，契约漂移 |
| P1 | 类继承 | 继承项目 Model 基类（若有，如 JavaBaseModel），非裸 pydantic | 序列化不带 alias/extra |
| P0 | Request/Response 分离 | `XxxRequest`/`XxxResponse` 后缀，未一类两用 | 一个类既当请求又当响应 |
| P1 | 不照搬实体表 | 只含链路读取字段，docstring 注明省略原因 | 字段一堆后端自动填充/只写项 |
| P1 | 标量 data | 标量用项目响应包装类泛型（若有，如 `ApiResult[T]`），无空 `XxxResponse` | 为 bool/int 造空响应类 |
| P1 | Field 约定 | 必填 `Field(...)` / 可选 `Field(None)` | 裸 `x: str` 无 description |
| P2 | 分组校验 | 项目后端校验链分组（若有，如 jakarta groups）→ 私有基类 + 分组子类 | 一个 Request 混多组必填 |

### AO 层审查

| 级 | 信号 | 验证 | 失败症状 |
| --- | --- | --- | --- |
| P1 | 继承项目 AO 基类 | 类签名 `(api_client, endpoints)`（若有，如 BaseAO） | 自建 HTTP 客户端 |
| P0 | 纯通信 | 无 `if response.code` / 无 `context.` / 无 factory | AO 里写业务逻辑 |
| P0 | 序列化 | 用项目 Model 序列化方法（若有，如 `to_payload()`），无裸 `model_dump()` | 后端收到 snake_case / None 脏字段 |
| P1 | 一 Controller 一 AO | 端点常量都属同一 Controller | 一个 AO 混多个 Controller |
| P1 | 端点常量 | 用项目端点常量 / OpenAPI 生成常量（如 `Endpoints.X`），无魔法字符串、无手写路径 | 路径散落字符串 / 手写镜像 |
| P0 | 无反向依赖 | 不 import Service | AO 依赖 Service（成环） |

### Factory 层审查

| 级 | 信号 | 验证 | 失败症状 |
| --- | --- | --- | --- |
| P1 | 继承项目 Factory 基类 | 构造 `(fake)`，存 `self._fake`（若有，如 BaseFactory） | 自建数据生成 |
| P1 | 注入项目 Fake 工具 | 无 `from faker import Faker`（用项目 Fake，若有） | 绕过唯一性封装 |
| P0 | 纯函数 | 无网络 / 无 `context` 参数 / 无副作用 | Factory 发请求或改全局 |
| P1 | 命名 | 方法 `build_*`，返回 `*Request` | `get_*`/`make_*` 命名 |
| P2 | 必填显式 | 必填参数显式列出，可选走 `**overrides` | 全 `**kwargs` 无类型 |

### Service 层审查

| 级 | 信号 | 验证 | 失败症状 |
| --- | --- | --- | --- |
| P0 | 注入 AO+Factory | 构造 `(xxx_ao, xxx_factory)`，无 `api_client` | Service 直连客户端 |
| P0 | 不持项目 Fake | 无 `self._fake` | Service 持有数据生成器 |
| P1 | context 取参 | 项目测试上下文取参（若有，如 `test_context.get_or_raise(CtxKeys.X)`） | 魔法字符串 key |
| P0 | 用 Factory | `self.user_factory.build_*`，无手搓 Request | `XxxRequest(...)` 直构 |
| P0 | 硬断言 | 项目断言工具硬断言（若有，如 `assert_api_result_success` / `require_success`，无 `check_*`） | Service 里用软断言 |
| P1 | 返回业务数据 | 返回 dict / model，非项目响应包装类 | 把响应包装类抛给上层 |
| P1 | 写回 context | 结果写回项目测试上下文（若有）供后续步骤 | 跨步骤靠返回值传 |

### Fixture 装配审查

| 级 | 信号 | 验证 | 失败症状 |
| --- | --- | --- | --- |
| P1 | scope | session 级（ao/factory/service） | function 级导致每用例重建 |
| P1 | AO 依赖 | 依赖项目登录 fixture（如有 `session_auth`）+ 对应 `*_client` | AO 没鉴权 / 绑错后端 |
| P1 | Factory 依赖 | 依赖项目 Fake fixture（如有 `fake`） | Factory 拿不到项目 Fake |
| P1 | 懒导入 | fixture 内 import（避免循环） | 模块顶部 import 成环 |
| P1 | 位置 | ao/factory/service fixture 在项目测试 conftest | 放错 conftest 注入不到 |

### Allure 报告审查

| 级 | 信号 | 验证 | 失败症状 |
| --- | --- | --- | --- |
| P0 | 分层 | API 用 Epic/Feature/Story，单测用 suite/sub_suite，未混 | API 测试用 suite/sub_suite |
| P1 | Epic/Feature | 模块级常量 + pytestmark 复用 | 每个类重写 |
| P1 | Title | 每方法有中文 title，参数化用 `{}`/`ids` | 裸 `test_xxx[0]` / title 含 `{...}` |
| P1 | Severity/id | 每方法标 severity + id | 无优先级 / id 缺失不稳定 |
| P2 | step | 多请求拆 step ≤5-7、命名业务化 | 「step1」无意义名 |
| P0 | attach | 走项目 allure 工具（若有），无手写 / 重复 attach | `allure.attach(json.dumps(...))` |

### 环境与配置审查（多环境项目）

| 级 | 信号 | 验证 | 失败症状 |
| --- | --- | --- | --- |
| P0 | 地址 / 账号 / 数据域单点 | 地址、账号、租户、DSN 全从 `env` 派生（不散落 `os.getenv`） | 写死地址 / 账号、切环境漏改 |
| P0 | 环境不回退 | 未知环境 / 受保护未授权 / 缺密钥 / 缺 `base_url` 时 exit 2 | 静默跑错环境或半套配置 |
| P0 | 不设能力开关 | 写操作 / DB 断言 / E2E 常开，无 `requires` 标记与 `capabilities` 开关；缺前置条件 fixture 失败非 skip | 用例被静默 skip 假绿 |
| P1 | 载体分工 | 字段模型与默认值在 `utils/env.py`、环境配置（含凭据）在 `.env.<env>`（gitignore）或 CI、`.env.example` 只放占位值，同一值不两处维护，端点/模型走 OpenAPI 生成物 | 配置漂移、双真相源 |
| P1 | 凭据分离 | 凭据只在 `.env` / CI 密钥，`.env.<env>` 与 `data/*.json` 无敏感值，`.env*` 已 gitignore | 凭据进 git |
| P1 | 数据隔离 | 造数带环境前缀，租户 / 账号按环境，存量 ID 走 `data/*.json` 基线或 Settings 字段 | 跨环境数据 / 账号串扰 |
| P1 | 报告标识 | `environment.properties` 含 `TEST_ENV` / `API_BASE_URL` / `CAPABILITIES` | 报告无法归因环境 |
| P2 | 受保护环境配置 | 只读 DB、`write_ops: false`、`e2e: false`、专用只读账号 | 用高权账号跑只读冒烟 |

### 发现问题后怎么修（指向）

| 失败类别 | 修法参照 |
| --- | --- |
| 任何 P0 跨层红线 | 对照本篇「AO 四层边界（硬约束）」对应红线条目的「说明」列改 |
| Model 层不合规 | 有 OpenAPI 快照时重跑生成器并按生成模型改引用；否则按 [dev-workflow.md](dev-workflow.md)「步骤 2」模板重写（继承基类、Field 约定、docstring） |
| AO / Factory / Service 结构不对 | 按 [dev-workflow.md](dev-workflow.md)「步骤 4 / 步骤 5」模板重写 |
| fixture 装配不对 | 按 [dev-workflow.md](dev-workflow.md)「步骤 5」fixture 三件套补齐 |
| 断言纪律不对 | 对照 [assertion-rules.md](assertion-rules.md) 规则一/规则四 |
| Allure 标签不对 | 按 [dev-workflow.md](dev-workflow.md)「Allure 装饰与报告」速查表补 |

### 输出格式建议

- 按级聚合输出：P0 逐条列（文件:行 + 失败症状 + 修法指向），P1 汇总提醒，P2 一笔带过。
- P0 清零前不算通过。

### 用例集对账审查

用例集完整性（非单文件架构，放最后整体看）：

| 级 | 信号 | 验证 | 失败症状 |
| --- | --- | --- | --- |
| P1 | 校验注解对账矩阵 | 带 jakarta 注解的接口能给出「注解 → 用例」对账（covered / n-a / skip 三态，见 [case-design/api.md](./case-design/api.md)「字段校验（必填 / 格式 / 长度 / 枚举 / 金额日期）」） | 用例几十条但字段校验用例个位数，多数注解静默无着落、无矩阵 |

### 一页纸总清单

- [ ] 层归属：每文件落在正确层目录、命名后缀对。
- [ ] 依赖方向：Service→AO+Factory，AO→项目 AO 基类+端点常量+Model，Factory→项目 Fake+Model，无环。
- [ ] 纯度（P0）：AO 纯通信、Factory 纯函数、Service 不持 Fake 不碰 api_client 不手搓 Request。
- [ ] Model：有 OpenAPI 快照时引用 `generated/schema.py`（生成物与快照一致），否则继承项目 Model 基类、Request/Response 分离；序列化走项目助手。
- [ ] Fixture：session 级、AO 依赖登录 fixture+正确 client、懒导入。
- [ ] 断言：Service 硬断言、成功判项目响应包装类 `is_success`（若有）。
- [ ] Allure：分层正确、Title+Severity+id 齐全、attach 走工具（若有）。
- [ ] 环境（多环境项目）：地址 / 账号 / 数据域从 `env` 派生，未知 / 受保护环境 fail fast。
- [ ] 写操作 / DB 断言 / E2E 常开覆盖，无 `requires` / `capabilities` 开关；凭据不进 `data/*.json`。
- [ ] 环境与配置纪律见 [environment-config.md](environment-config.md)。
- [ ] 对账：带校验注解的接口有「注解 → 用例」矩阵，无静默遗漏（P1，见「用例集对账审查」）。
