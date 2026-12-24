---
name: pytest-autotest
description: "pytest 自动化测试方法论与工程落地：接口用例（AO 四层、两层断言、Allure 分层、DB 只读、用例双入口、字段对账矩阵、多环境与账号池）、BDD 业务流程剧本（Gherkin、tests/bdd/ 大本营、scenario/e2e 双 runner、scenario_context 跨步骤状态）与 UI 自动化（选器优先级、web-first 断言、用例隔离、flaky 自愈、PO 四层、E2E 运行口径）。当用户要「pytest 接口自动化、写业务流程测试、加 .feature 测试、审批或全生命周期场景、设计 UI 测试场景、写 Playwright/E2E 测试、选选择器、flaky 排查、page object、DB 只读断言、从需求/story 写接口测试、字段校验对账、搭分层骨架、审查测试代码架构、多环境跑测试」，或提到 pytest-bdd/Gherkin/Playwright/E2E/page object 时使用。"
user-invocable: false
paths:
  - "**/*.py"
  - "**/*.feature"
  - "**/*.spec.ts"
---

# pytest-autotest —— pytest 接口、剧本与 UI 测试一体

自包含、不读项目本地规则文件、不凭记忆；决策骨架在下方各节，细节以「按形态路由」表指向的 references 为单一真相源。

## 按形态路由

| 你要做什么 | 走哪 | 读什么 |
| --- | --- | --- |
| 写/改接口测试 | 开发形态 | [dev-workflow.md](references/dev-workflow.md) + [case-design/api.md](references/case-design/api.md) |
| 从 OpenAPI 生成端点与模型（或检查生成物过期） | 契约生成 | [dev-workflow.md](references/dev-workflow.md)「步骤 1 / 步骤 2 / 步骤 3」 |
| 写多步骤业务流程/审批流/全生命周期剧本 | BDD 形态 | [bdd.md](references/bdd.md) |
| 写/改 UI 自动化（E2E、页面流程、选器、自愈） | UI 形态 | [ui-runtime.md](references/ui-runtime.md) + [case-design/ui.md](references/case-design/ui.md) |
| 审查测试代码架构合规（四层边界/纯度/装配/Allure） | 审查形态 | [architecture.md](references/architecture.md) |
| 查规则红线（层边界/断言/建模/Allure/DB/目录） | 规则库 | [architecture.md](references/architecture.md) / [assertion-rules.md](references/assertion-rules.md) / [allure-rules.md](references/allure-rules.md) |
| 配置多环境 / 切环境 / 账号池 / 受保护环境 | 规则库 | [environment-config.md](references/environment-config.md) |
| 结构化测试数据（账号池角色表 / 基线 ID / 数据集） | 规则库 | [environment-config.md](references/environment-config.md)「结构化数据」 |

## AO 四层落地

一次请求生命周期：`Test → Service → AO → APIClient → ApiResult`，跨步骤状态走 `TestContext`。

| 层 | 职责 | 禁止 |
| --- | --- | --- |
| AO | 纯 HTTP 通信，一个 Controller 一个 AO | 业务逻辑、碰 TestContext、依赖 Service |
| Service | 业务编排：context 取参 → Factory 构造 → AO 发请求 → 硬断言 → 写回 context | 持有 Fake、手搓 Request、绕过 AO 直连 api_client |
| Factory | 纯数据构建，注入项目 Fake，纯函数无副作用 | 网络、副作用、接 context 参数 |
| Model | 类型契约：OpenAPI 生成模型或手写模型继承基类，Request/Response 分离 | 手改生成物、照搬后端实体表 |

依赖单向：Service → AO → APIClient。

## 契约生成（有 OpenAPI 快照的项目）

后端导出 `openapi.json` 快照入库，前端类型与 autotest 端点 / 模型都从同一份快照生成，不手写镜像：

- 生成物落 `generated/endpoints.py`（按路径资源段分组、按后端显式唯一 `operationId` 去分组前缀派生语义动作键，如 `Endpoints.USERS.LIST` / `Endpoints.AUTH.LOGIN`；同 URL 多操作共享路径常量，路径含前缀；只允许 GET / POST）与 `generated/schema.py`（pydantic v2）；生成器 `scripts/gen_from_openapi.py` 带 `--check` 门禁，生成物与快照同一提交，勿手改。
- schema 名以 `Request` 结尾的生成模型继承 `StrictApiModel`（`extra=forbid`），响应模型继承 `ApiModel`（`extra=ignore`）；基类、统一信封与序列化助手留 `models/common.py`。
- 生成模型带服务端约束：正向直接用；负向探针显式绕过本地校验（`model_construct`），交服务端裁决。
- spec 未暴露的接口（`@Hidden` 等）进手写补充常量并注明原因；端点与模型不再进配置载体。

## 两层断言纪律

| 类别 | 函数族 | 行为 | 用在哪 |
| --- | --- | --- | --- |
| 硬断言 | `require_*` | 失败立即抛，Fail-Fast | Service 层前置、测试前置 |
| 软断言 | `check_*` | 失败收集到用例结束汇总 | Testcase 多检查点 |

- Service 层只用硬断言。
- 负向用例直调 AO（绕过 Service 的成功硬断言）。
- 断言入口统一走项目断言层（`ResponseChecker` / `require_*` / `check_*`），禁散落 `assert_*`。

断言自封装（强制，先建后用）：

- 先落断言层 `utils/assert_utils.py`，模板见 [assets/assert_utils.py](assets/assert_utils.py)。
- 模板提供 `ResponseChecker` 硬 `require_*` + 软 `check_*`。
- 已有断言基建包的项目建适配层 re-export，不重复实现第二套。
- Service 暴露领域语义 `require_<domain>`，`tests/` 只编排场景 + 调语义断言。
- 禁裸 `assert`（含 `with check: assert`），多检查点用项目 `check_*` 助手，`with check:` 只出现在断言层内部。
- 纯逻辑自检（如数据目录长度）保留时，在该行或紧邻上一行注释「纯逻辑自检」。
- 验收：`grep -rn '^[[:space:]]*assert ' tests/ services/` 应为 0。
- `unit_tests/` 与 `conftest.py` 除外，Hook P13 红线拦截反馈。

## Allure 分层标签（团队强制）

- API 测试用 `Epic` + `Feature` + `Story`（取自 requirements 同名），单测用 `suite` + `sub_suite`，禁混用。
- Title 必填语义化，Severity 必标，id 必填唯一稳定。
- 请求级 step 由 APIClient 收口，多请求用例必拆业务 step。
- attach 走项目工具不手写。
- lint P01（ERROR 档）按层校验：API 测试查 title/severity/id，单测只查 title。

## DB 只读断言（若项目接了 DB）

- 只在 API 不可信/不可见时用（软删除、审计字段、状态、关联表、计数）。
- 只读红线：不写、不替代 API 做数据准备。

## 用例设计（双入口，AC 是验收真相源）

- 按业务场景（非接口动作）组织，正向 / 负向 / 批量 / 边界 四类。
- 需求侧（正向交付）：story AC 逐条映射正向用例，AC 覆盖不到的实现细节再走八步推导法补。
- 用例用 `@pytest.mark.ac(...)` 标注 AC ID（`<story-id>-ac<n>`），供项目契约工具的 trace 核对层级覆盖；只标本用例直接证明的 AC（通常 1 条，最多 2–3 条）。用例名、Allure 标题与 docstring 只写场景描述与失败锚点，不写 AC ID；不关联 AC 的用例用原生用例、不挂标注。
- 实现侧（存量补测）：从后端校验链路（校验注解 + 业务异常 + 错误码）反推用例集。
- 字段校验对账（硬性，两入口共同底线）：带 jakarta 校验注解的接口必产「注解 → 用例」对账矩阵（covered / n-a / skip 三态）。
- 矩阵模板见 [case-design/api.md](references/case-design/api.md) 的字段校验节。
- 真相源是后端 DTO 注解，AC 没提也照样扫。
- 对账禁静默遗漏，连矩阵都没有 = 字段校验没做。
- 复用既有 AO/Service/Model，不重复造。

## 接口与 E2E 验证

- 后端在跑才能跑接口测试（按项目部署规则确认），pytest 命令形态（全量/按域 marker/冒烟/回归/e2e）以项目真实 marker 为准。
- 测试作用域默认受影响集，按变更接口/受影响用例/marker 选择。
- 示例：`uv run pytest tests/epic_x/feature_y -m "<相关 marker>"`，返工用 `--lf`。
- 全量回归只在交付基线、公共契约、影响面不可判时跑并写触发条件，不在每批/每次返工跑全量。
- 团队统一 uv + ruff + pytest，测试命令一律 `uv run pytest ...`。
- 禁新项目用 poetry / pip / black / isort / flake8。
- 存量项目必须迁移到 uv + ruff（`uv init` → `uv add --dev ...` → `uv lock`）。
- 迁移完成前可临时 `poetry run pytest` / `pytest`，但列为阻塞项，不得作为终态。
- 跑 pytest 收结果，分类失败：断言失败 / 通信异常 / 后端没起。
- AC 逐条核对 covered / gaps / redundant，全覆盖不强行造、有缺口不瞒。
- 校验注解对账复核：带 jakarta 注解的接口都有对账矩阵，每条 covered / n-a / skip 有着落，矩阵与实际用例对得上，无静默遗漏。

## 形态分派（BDD / UI）

接口用例之外有两种形态，按场景判定进哪个视图。

流程剧本（BDD）：

- 判定问句：这条场景讲不讲得出一个业务故事（作为谁、为某目的、做某事、得到某业务结果）？
- 讲得出且 PM 会想读 → 读 [bdd.md](references/bdd.md)，全进 `tests/bdd/`。
- 讲不出、本质是「N 种输入 × 断言」（负向越权矩阵、断言密集、数据驱动）→ pytest 编排，归 `feature_*/api/`。

UI 自动化：

- 页面流程、选器、视觉 AC、E2E 运行口径 → 读 [ui-runtime.md](references/ui-runtime.md)。
- 页面级真 e2e 进 `tests/bdd/e2e/`，与 BDD 共享 features 池。

## References（按触发读，不全文预读）

「按形态路由」表已覆盖开发 / BDD / 审查 / 红线 / 多环境入口；路由表未覆盖、按动作触发的：

- 建断言层时读 [assets/assert_utils.py](assets/assert_utils.py)。
- 模板含硬 `require_*` + 软 `check_*` 与点分字段/列表断言。
- 复制到项目断言层后按项目信封适配（成功码 / 字段名 / HTTP 客户端），用例与 Service 只消费。
- 字段对账矩阵见 [case-design/field-contract.md](references/case-design/field-contract.md)。
- 该篇覆盖前端规则 × 后端注解 × DB 约束对账、判定处置与边界口径。
- 只跑/看测试结果、不写用例不改结构不查红线时，References 一律不用读。
