# dev-workflow —— 接口测试开发全流程（开发形态）

规则硬约束（四层边界 / 断言纪律 / Allure 规范 / 建模规范）在各规则篇（文内决策点已链接），本文件只讲流程与模板。设计用例的需求侧 / 实现侧双入口在「设计用例：AC 映射 + 八步推导法」合流。

> 其他场景：审查测试代码走本 skill 审查形态（[architecture.md](architecture.md)），BDD 流程测试走 [bdd.md](bdd.md)，utils 单测走 `autotest:pytest-unit-test`。

## 项目硬约定（搭之前必读，按项目实际确认）

1. 接口模型与端点常量来自 OpenAPI 生成物（`generated/schema.py` / `generated/endpoints.py`），生成物禁手改；生成模型继承项目 Model 基类（如 `ApiModel`），序列化走项目助手（如 `to_payload()` / `to_multipart_fields()`），禁裸 `model_dump()`。
2. Factory 注入项目 Fake 工具（若有，如 `utils/fake.py` 的 `Fake`），禁裸 `from faker import Faker`。
3. 成功判定用项目响应包装类（若有，如 `ApiResult.is_success` 即 `code == 0`，非 HTTP 200），Service 层硬断言用项目断言工具（若有，如 `assert_api_result_success` / `require_success`）。
4. 跨步骤状态走项目测试上下文（若有，如 `TestContext` + `CtxKeys`）。
5. 多后端按项目后端分 `ao/<backend>/` 目录（如 `platform` / `test`，按项目实际后端名替换），端点按项目端点配置全路径约定，项目 AO 基类（若有）不加前缀。
6. 登录令牌由项目登录 fixture（若有，如 `session_auth`）注入共享客户端，加密 / 签名按项目实际约定。

> 搭之前先确认项目实际有哪些基类/工具/后端：有则用，无则按本 skill 通用模板落地。

## 搭四层基建

### 核心架构：四层

```
Test ──只调 Service、做断言──▶ Service ──context 取参─▶ Factory.build_* ──▶ AO ──▶ APIClient ──▶ 项目响应包装类
                                  ▲                                                              │
                                  └──────────── 写回 context ────────────────────────────────────┘
```

| 层 | 目录 | 一句话 |
| --- | --- | --- |
| Model | `generated/schema.py`（生成）+ `models/common.py`（基类/信封/助手） | OpenAPI 生成的 Request/Response 类型契约；无 OpenAPI 时手写并继承项目 Model 基类 |
| AO | `ao/<backend>/<name>_ao.py` | 纯 HTTP，一 Controller 一 AO，继承项目 AO 基类（若有） |
| Factory | `data/factories/<backend>/<name>_factory.py` | 纯数据构建，注入项目 Fake |
| Service | `services/<name>_service.py` | 编排 AO+Factory+context+断言（无基类） |

> 目录路径为通用示例，按项目实际目录结构替换。四层职责边界与跨层红线见 [architecture.md](architecture.md) 的「AO 四层边界」节。

### 步骤 0：先定环境，再冒烟（确认接口能通）

- 多环境项目按 [environment-config.md](environment-config.md) 落 `utils/env.py`（env-only `Env` 模型）+ `.env.<env>`（如 `.env.local` / `.env.dev`，gitignore）+ `.env.example`（模板），`TEST_ENV`（缺省 `local`）或 `--env` 选环境。
- 接口端点与模型不由配置承载：有 OpenAPI 快照时生成到 `generated/`（见「步骤 1」契约生成）。
- 单环境项目可简化为 `base_url` 环境变量回退。
- 环境差异只影响 `.env.<env>` 配置值（地址 / 凭据 / 超时），不进代码分支，不改变用例集合。
- 确认项目登录 fixture（如有 `session_auth`）能登录：选中环境的 `base_url` 可达、对应 `.env.<env>` 配好账号凭据。
- 多角色场景走 `account("role")` 取账号池。
- 手写一条最小冒烟：直调 AO，项目断言工具硬断言成功（如有 `assert_api_result_success(response)`），确认成功 code（按项目约定，如 `code == 0`）。
- 需求侧交付且后端未就绪时，冒烟顺延到后端联调就绪：四层基建与用例可先行，不空等。

### 步骤 1：读契约，抽 4 项

契约真相源优先是后端导出的 `openapi.json` 快照（仓库根，入库）；抽的 4 项从快照与 Controller 注解取，一次抽好两处用：

- 契约生成（有快照的接口先做）：`uv run python scripts/gen_from_openapi.py` 生成 `generated/endpoints.py` + `generated/schema.py`（`datamodel-code-generator`，pydantic v2）；`--check` 进 CI 门禁。生成物进 git，与快照、前端类型同提交；生成物禁手改，接口变更走「导出快照 → 重生成」。
- 实现侧：没有快照时在后端仓库定位 Controller 抽；有快照以快照为准，快照与实现不一致先重导快照。
- 需求侧：先从 story 的 tech spec / 接口文档抽，后端联调就绪后按实际实现校准，出入处以实际契约为准重生成并回写 spec 漂移（spec 是意图，wire 上跑的是真相）。

1. 端点：`openapi.json` 的 `paths`（生成物按路径资源段分组、按 `operationId` 去分组前缀派生语义动作键，全路径含前缀；spec 未暴露的 `@Hidden` 接口进手写补充常量）。
2. 参数类型：`@RequestBody XxxRequest` / `@RequestParam` / `@PathVariable` / `List<Entity>`（批量契约）。
3. 返回包裹：项目响应包装类（如有 `ApiResult<T>`，成功 code 按项目约定），参照项目全局异常处理器现状（Grep `@RestControllerAdvice` / `ApiResult`，按项目既有模式）。
4. 校验注解/切面：`@Valid`、jakarta validation（如有 `@NotBlank`/`@Size`/`@Pattern`/groups）、`@PreAuthorize`（权限码）、自定义校验。

### 步骤 2：建 Model

有 OpenAPI 快照时 Model 不手写，直接引用 `generated/schema.py`：请求 schema（名以 `Request` 结尾）继承 `StrictApiModel`（`extra=forbid`），响应模型继承 `ApiModel`（`extra=ignore`）；`models/common.py` 只留基类、统一信封泛型与序列化助手。

生成模型带服务端约束（`min_length` / `pattern` / 枚举），使用纪律：

- 正向用例：直接构造 / 校验，本地校验提前拦住测试自己拼错的载荷。
- 负向探针：显式绕过本地校验（`Model.model_construct(...)`），非法载荷交服务端校验链裁决，不因本地约束发不出请求。
- multipart / 文件字段：用项目序列化助手（如 `to_multipart_fields()`）投影文本字段，文件字段单独组装。

无 OpenAPI 的项目手写 Model，硬约束（不照搬实体、Field 约定、分组）见 [architecture.md](architecture.md) 的「Model 层建模规范」节。模板（`models/user.py` 节选，示例，按项目实际替换）：

```python
from typing import Optional
from pydantic import Field
from models.common import JavaBaseModel  # 示例：项目 Model 基类，按项目实际路径/类名替换


class UserCreateRequest(JavaBaseModel):
    """创建用户请求（参照后端 UserController.create 链路）。

    有意省略：id（后端生成）、createTime/updateTime（自动填充）。
    """

    username: str = Field(..., description="用户名")
    email: Optional[str] = Field(None, description="邮箱")
    phone: Optional[str] = Field(None, description="手机号")
    gender: Optional[int] = Field(1, description="性别 1男 2女")


class UserDetailResponse(JavaBaseModel):
    """用户详情响应（extra=ignore 兜底后端多余字段）。"""

    id: int = Field(..., description="用户ID")
    user_code: str = Field(..., description="用户编码")
    username: str = Field(..., description="用户名")
```

> snake_case 字段名靠项目 Model 基类的 alias 转换（若有，如 `alias_generator=to_camel`），项目序列化方法（若有，如 `to_payload()`）走 `by_alias`：后端收到 `userCode`，你写 `user_code`。

### 步骤 3：端点常量（生成物）

- 有 OpenAPI 快照：端点从 `generated/endpoints.py` 引用（`Endpoints.USERS.DETAIL` / `Endpoints.AUTH.LOGIN` 等，按路径资源段分组、按 `operationId` 去分组前缀派生语义动作键，全路径含前缀），禁手写路径字符串，也不再维护端点配置树 / 点分 key；只允许 GET / POST。
- 接口落地纪律：后端改接口 → 导出 `openapi.json` 快照 → 重跑生成器 → `--check` 门禁挡过期生成物。
- spec 未暴露的接口（`@Hidden` 等）：在生成物之外的手写文件登记并注明原因，不混进生成物。
- 无 OpenAPI 的项目：按项目既有端点配置 / 常量形态维护。

### 步骤 4：建 AO + Factory

AO（`ao/platform/user_ao.py`，示例，按项目实际替换）：

```python
from typing import Any
from ao.base_ao import BaseAO  # 示例：项目 AO 基类，按项目实际路径/类名替换
from generated.endpoints import Endpoints  # 示例：OpenAPI 生成端点常量（分组 + operationId 语义键，如 Endpoints.USERS.LIST）


class UserAO(BaseAO):
    """用户管理 AO（UserController /user）——纯 HTTP 通信。"""

    def create(self, request) -> Any:
        """创建用户。"""
        return self._post(Endpoints.USERS.CREATE, json_data=request.to_payload())

    def page(self, request) -> Any:
        return self._get(Endpoints.USERS.LIST, params=request.to_payload())

    def delete(self, id_list: list[int]) -> Any:
        return self._post(Endpoints.USERS.DELETE, json_data={"idList": id_list})
```

Factory（`data/factories/platform/user_factory.py`，示例，按项目实际替换）：

```python
from data.factories.base_factory import BaseFactory  # 示例：项目 Factory 基类，按项目实际路径/类名替换
from models.user import UserCreateRequest


class UserFactory(BaseFactory):
    """用户数据工厂——纯函数构造 Request，注入项目 Fake。"""

    def build_create_request(
        self, username=None, email=None, phone=None, gender=1
    ) -> UserCreateRequest:
        """构建创建用户请求；未传字段用项目 Fake 生成唯一值。"""
        return UserCreateRequest(
            username=username or f"u{self._fake.generate_prefixed_unique_code('', 6, 10)}",
            email=email or self._fake.unique.email(),
            phone=phone or self._fake.unique.phone_number(),
            gender=gender,
        )
```

> AO 禁业务逻辑、context、裸 `model_dump()`，Factory 禁网络、副作用、context。完整红线见 [architecture.md](architecture.md) 的「AO 四层边界」节。

### 步骤 5：建 Service + Fixture 装配

Service（`services/user_service.py`，示例，按项目实际替换）：

```python
import logging
from ao.platform.user_ao import UserAO
from data.factories.platform.user_factory import UserFactory
from utils.assert_utils import assert_api_result_success  # 示例：项目断言工具，按项目实际路径/函数名替换

log = logging.getLogger(__name__)


class UserService:
    def __init__(self, user_ao: UserAO, user_factory: UserFactory):
        self.user_ao = user_ao
        self.user_factory = user_factory

    def create(self, username=None, email=None, phone=None, gender=1) -> dict:
        request = self.user_factory.build_create_request(
            username=username, email=email, phone=phone, gender=gender
        )
        log.info(f"创建用户 | username={request.username}")
        result = self.user_ao.create(request)
        assert_api_result_success(result)  # 项目断言工具硬断言（Fail-Fast，若有）
        data = result.safe_data  # 项目响应包装类取数方法，示例
        log.info(f"创建用户成功 | id={data.get('id')} | userCode={data.get('userCode')}")
        return data
```

> Service 注入 `AO`+`Factory`（禁直持 `api_client`、禁持 Fake、禁手搓 Request），只用硬断言，返回业务数据不抛包装类。断言纪律见 [assertion-rules.md](assertion-rules.md)。

四件套建好后，在项目测试 conftest 加 session 级 fixture，用例才能注入：

```python
@pytest.fixture(scope="session")
def user_ao(platform_client, endpoints, session_auth):  # session_auth 为项目登录 fixture（若有）
    """用户 AO（绑定 platform_client，依赖会话登录）。"""
    return UserAO(platform_client, endpoints)


@pytest.fixture(scope="session")
def user_factory(fake):  # fake 为项目 Fake fixture（若有）
    return UserFactory(fake)


@pytest.fixture(scope="session")
def user_service(user_ao, user_factory):
    return UserService(user_ao, user_factory)
```

- AO 绑哪个客户端按项目实际后端（如 `platform` 模块 → `platform_client`）。
- 项目端点来自生成常量时，fixture 不再注入 `endpoints` 字典，AO 直接引用 `Endpoints.*`（示例里的 `endpoints` 参数仅在无生成物的旧项目保留）。
- 多后端是否共享登录令牌按项目约定。
- fixture 内懒导入（import 写在 fixture 内）避免循环依赖。

### 会话令牌与前置数据

- 项目若无预置数据体系，用 `.env` 超管经项目登录 fixture（如有 `session_auth`）登录即可。
- 需要业务数据（如用户）→ 测试内 `xxx_service.create()` 建并 `finally` 清理（参照项目 canonical CRUD 用例，若有）。

## 设计用例：AC 映射 + 八步推导法

用例设计两个入口按交付场景选，最终在同一用例集合流。共同底线：AC 是验收真相源，每条正向用例都能回溯到 story 的某条 AC。八步推导法补的是 AC 覆盖不到的实现级负向/边界，不是替代 AC。

| 入口 | 何时用 | 走法 |
| --- | --- | --- |
| 需求侧（正向交付，常态） | 跟 story 走的新功能开发，后端可能同链路进行中 | 先 AC→用例映射（下「需求侧入口」），再用八步推导法补全 |
| 实现侧（逆向补测） | 存量接口补测试、覆盖率缺口驱动的补测 | 直接八步推导法（下「实现侧入口」），正向用例事后回填 AC 关联 |

### 需求侧入口：AC → 用例映射（先做）

1. 读 story 的 AC（Given-When-Then），逐条转业务场景用例：Given=前置数据（Service 建）、When=接口动作、Then=业务终态断言（断言纪律见 [assertion-rules.md](assertion-rules.md)）。
2. 字段校验对账（硬性，AC 映射完不是终点）：凡 Request DTO 带 jakarta 校验注解的接口，必跑八步推导法第 1-2 步扫后端注解，产「注解 → 用例」对账矩阵，真相源是后端 DTO 注解，story 没提也照样扫，禁静默遗漏。
   - 矩阵 covered / n-a / skip 三态，模板见 [case-design/api.md](case-design/api.md) 的「校验注解对账矩阵」节。
   - AC 写不清的实现细节（错误码、校验分支、边界值、批量语义）记待补清单，交第 2-4 步从后端实现确认。
3. 后端未就绪：四层基建照「搭四层基建」先行，用例可先写、按项目约定标注待联调（如 `skip` 标「待后端就绪」）。后端就绪后跑步骤 0 冒烟校准，出入回写 spec。
4. 测试发现 AC 之外的必要场景禁私造 AC：用例注释挂对应业务规则/需求条目号，确实无出处就如实标「超 AC 补强」，交需求侧裁决是否回写 story。

### 实现侧入口：八步推导法（从后端校验链路反推）

从后端校验链路反推该测哪些用例。步骤 1 已在「搭四层基建」完成则跳过第 1 步。

### 1. 定位契约

见「步骤 1」抽的 4 项（端点/参数类型/返回包裹/校验注解）。

### 2. 扫校验注解（项目后端校验链，按项目实际）

- jakarta 校验注解逐个扫（必填 / 长度 / 格式 / 数值范围 / 级联 `@Valid` / groups 分组，注解清单见「步骤 1」第 4 项）。
- 权限：`@PreAuthorize` 的权限码 → 权限契约用例（无权限应失败，错误码按项目约定，如 `ACCESS_DENIED`(11005)，agent 运行时 Grep 项目全局异常处理器确认）。

### 3. 追 Service 校验链

Controller → Service → 抛业务异常（如有 `BizException(CommonResultCode.X)`，按项目实际）。grep Service 里的 `throw new BizException(...)` / `Assert.xxx`，收集所有校验点与对应 code + message。

### 4. 按确定性分类（决定能否硬断言）

| 类别 | 断言策略 | 例子 |
| --- | --- | --- |
| 确定性 | 硬等或 `check_msg_contains` | 必填缺失、格式非法、长度越界 |
| 配置依赖 | 只断失败（`check_failed`），不硬等 message | 枚举字典值、业务规则配置 |
| 状态依赖 | 只断失败（`check_failed`），不硬等 message | 已存在、已启用、被引用 |

### 5. 设计用例集

- 正向：走 Service（隐式信任硬断言），验业务终态。
- 字段格式参数化：`@pytest.mark.parametrize` 覆盖 `@Pattern`/`@Size`/`@Email` 各分支。
- 重复/已存在：建一条再建同名，期望失败。
- 契约边界：`List<Entity>` 批量取首元素、`id` 不存在，测后端的实际契约。

### 6. 负向用例绕过 Service 直调 AO

正向走 Service，负向必须直调 AO：Service 内部硬断言成功，负向若走 Service 会被它先挡掉。拿到失败响应后用 `check_failed` + `check_msg_contains`。完整断言纪律见 [assertion-rules.md](assertion-rules.md) 规则四。

### 经验捷径表（信号 → 决策）

| 后端信号 | 测试决策 |
| --- | --- |
| Service 内硬断言成功（如 `assert_api_result_success`） | 负向必须绕过 Service 直调 AO |
| `@PreAuthorize("hasAuthority('x:add')")` | 权限契约用例：无权限期失败错误码（按项目约定） |
| 抛业务异常（如 `BizException(CommonResultCode.X)`） | 用对应 code 断言，message 用 `contains` 不精确等 |
| `List<Entity>` 入参 | 批量契约用例：取首元素 / 整批 / 空列表 |
| `id` / `ver` 字段 | 不存在 / 脏数据（乐观锁 `ver`）用例 |
| 后端无校验的字段 | `pytest.mark.skip(reason=...)`，别写脆弱失败用例 |
| 失败 message 带动态片段（ID/时间） | `check_msg_contains` / 正则，禁精确等 |

### 项目错误响应分层（速查，按项目实际）

- HTTP 200 + 成功 code：业务成功（成功码按项目约定，如 `code==0`）。
- HTTP 200 + 失败 code：业务失败，负向用例的主战场。
- HTTP 400：参数校验（jakarta `@Valid`，若有）/ JSON 不可读。
- HTTP 401 令牌无效、403 权限不足、404 接口不存在。
- HTTP 500：通常是后端 bug，标 `xfail`。部分接口对异常输入返回 500 而非干净业务码，用 `xfail(strict=False)` 或只断失败 code。

### 按接口类型的细化指引

| 接口类型 | 指引 | 要点 |
| --- | --- | --- |
| 写操作（新增/修改/删除） | [case-design/api.md](case-design/api.md)「写操作」 | 字段参数化指向、重复/不存在、批量契约、乐观锁 |
| 状态切换（启用/禁用） | [case-design/api.md](case-design/api.md)「状态切换」 | `selectByIds.get(0)` 陷阱、幂等、前置状态 |
| 查询（分页/列表/详情/标量） | [case-design/api.md](case-design/api.md)「查询」 | 断结构不断 code、`total ≥1/==0`、分页边界、标量 `ApiResult[T]` |
| 字段校验（金额/日期/枚举/必填） | [case-design/api.md](case-design/api.md)「字段校验」 | 基线+篡改+双向断言、注解→用例映射、无校验 skip |

## Allure 装饰与报告

> 硬约束（分层禁混用、Title/Severity/id 必填、反模式）见 [allure-rules.md](./allure-rules.md)，本节只讲怎么做。

### 装饰器速查表

| 位置 | 装饰器 | 说明 |
| --- | --- | --- |
| 模块顶部（pytestmark） | `@allure.epic` + `@allure.feature` | 取 requirements 同名（Epic/Feature），`@allure.tag` 按 Controller 可选 |
| 类 | `@allure.story("...")` | 场景分组（API），多 Feature 文件改类级 `@allure.feature` |
| 方法 | `@allure.title` + `@allure.severity` + `@allure.id` | 必填（id 唯一稳定），`@allure.issue` / `@allure.link` 可选 |

> 单测（项目单测目录）不用 Epic/Feature/Story，改用类级 `@allure.suite` + `@allure.sub_suite`（分层禁混用细则见 [allure-rules.md](./allure-rules.md) 规则一）。

### 用模块级常量复用 Epic / Feature

```python
import allure
import pytest

# 项目 allure 常量（若有，如 constants/allure.py），按项目实际路径/常量名替换
from constants.allure import EPIC_XXX, FEATURE_XXX

pytestmark = [
    allure.epic(EPIC_XXX),
    allure.feature(FEATURE_XXX),
    allure.tag("UserController"),
]


@allure.story("查询")
@pytest.mark.platform  # 示例标记，按项目实际 marker 替换
class TestUserQuery:
    @allure.title("分页查询用户：默认分页返回 records 与 total")
    @allure.severity(allure.severity_level.NORMAL)
    @allure.id(1001)
    def test_page_default(self, user_service): ...
```

多 Feature 文件（一个文件两个功能）：模块级只挂 `allure.epic`，每个类用 `@allure.feature(...)` 各自标。

### 参数化 title：占位符 vs ids

```python
# 方式一：{} 占位符（必须与参数名完全一致）
@pytest.mark.parametrize("status", [0, 1])
@allure.title("按状态 {status} 过滤用户")
def test_filter(status): ...

# 方式二：ids（优先级更高，覆盖占位符）
@pytest.mark.parametrize("status", [0, 1], ids=["禁用", "启用"])
@allure.title("按状态过滤用户")
def test_filter(status): ...
```

二选一（占位符 / ids 的禁令与细则见 [allure-rules.md](./allure-rules.md) 规则二）。

### step 拆分

请求级 step 由 APIClient 基建自动产生（见下「attach 报文留痕」），用例无需为「报告有步骤」手写。本节约束业务动作 step：多请求 / 流程 / 循环请求用例按业务动作拆 `with allure.step("..."):`（每个动作至少一个，断言归入对应动作，单接口单断言用例无需）。粒度约定（≤5-7、嵌套 ≤2、命名业务化）见 [allure-rules.md](./allure-rules.md) 规则四：

```python
def test_user_crud_lifecycle(self, user_service):
    with allure.step("创建用户"):
        created = user_service.create()
    with allure.step("禁用并校验状态"):
        user_service.update_status([created["id"]], 0)
        check_field_equals(user_service.get_by_id(created["id"]), "status", 0)  # 软断言走项目 check_*
```

### attach 报文留痕（请求级 step 收口）

不手写 `allure.attach(json.dumps(...))`，走项目 allure 工具（若有，签名按项目工具实际，参数顺序/默认 name 各项目不同）。项目 APIClient 自动留痕每次请求/响应且收口为请求级 step，attach 挂 step 内、禁裸挂测试级：

```python
# APIClient 统一请求出口内（示例，按项目实际工具替换）
with allure.step(f"{method} {path} → {raw.status_code}"):
    attach_json(request_meta, name="request")
    attach_response(result)
```

收口后任何用例（含最简单单接口）报告都自动有请求步骤结构。细则（禁裸挂测试级、禁重复 attach 同一报文）见 [allure-rules.md](./allure-rules.md) 规则五。

### 本地冒烟 → 真机 → 报告

```bash
# 语法 + 收集检查（无需后端）
uv run python -m py_compile ao/<backend>/<name>_ao.py services/<name>_service.py
uv run pytest --collect-only -q

# 真机跑（需对应后端起）
uv run pytest tests/epic_xxx/feature_xxx/api/test_<name>.py -v   # 路径示例，按项目实际

# 看报告（需 allure CLI：brew install allure）
allure serve allure-results
allure generate allure-results -o pytest-allure-report --clean && open pytest-allure-report/index.html
```

## Checklist

- [ ] 正向用例可回溯 story AC（需求侧入口），AC 覆盖不到的负向/边界由八步推导法补齐。
- [ ] Controller 4 契约已抽（端点/参数类型/返回包裹/校验注解）；有 OpenAPI 快照的项目端点与模型由 `scripts/gen_from_openapi.py` 生成且 `--check` 通过，无手写路径 / 镜像。
- [ ] Model 继承项目 Model 基类（若有）、Request/Response 分离，序列化走项目助手（无裸 `model_dump`）；负向探针显式绕过生成模型本地约束。
- [ ] AO 纯 HTTP 无逻辑（继承项目 AO 基类若有），Factory 注入项目 Fake、`build_*` 纯函数。
- [ ] Service 注入 AO+Factory、硬断言后返回业务数据，项目测试 conftest 加了 3 个 session fixture（懒导入）。
- [ ] 用例按八步法覆盖正/负/批量/边界，负向直调 AO，无校验字段 skip 不硬凑。
- [ ] 带 jakarta 注解的接口必带对账矩阵：每条注解 covered / n-a 有着落，无注解字段进 skip 记录，无静默遗漏（见 [case-design/api.md](case-design/api.md) 的「校验注解对账矩阵」节）。
- [ ] Allure 用 Epic/Feature/Story（模块级常量）+ Title + Severity + id，参数化 title 无 `{...}` 字面量，多请求用例按业务动作拆 step，APIClient 留痕收口请求级 step。
- [ ] `py_compile` 与 `--collect-only` 通过、真机跑通、报告分层正确。
