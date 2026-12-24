# Allure 报告规范（硬约束）

> 操作（装饰器速查、生成查看）查 SKILL.md「Allure 装饰与报告」节。
> 基建类名约定：下文 `allure_utils` / `apply_common_allure_labels` / `attach_json` 等为项目 allure 工具，agent 运行时 Grep 项目现有 allure 工具确认，按等价基建替换，不假设项目有某个工具。
> 关联：测试目录组织与四层边界见 [architecture.md](architecture.md)。

## 核心原则

- 报告是给人看的：一眼分清「这是哪个平台的哪个功能、测了什么场景、多严重、报文长啥样」。
- 标签分层不可混用，Title 必填，Severity 必标，报文 attach 走工具不手写。
- 报告必须有步骤结构：请求级 step 由 APIClient 基建自动收口（规则五），业务动作 step 由用例按场景拆（规则四），API 用例报告禁退化为平铺附件。

## 规则一：分层标签禁混用

> Epic / Feature / Story 取自 requirements 文档同名（epic / feature / story 的中文名），与测试目录三者同名，见 [architecture.md](architecture.md)「测试目录组织（tests/ 镜像 requirements + marker 体系）」。

| 测试类型 | 用 | 位置 |
| --- | --- | --- |
| API 测试 | `Epic` + `Feature` + `Story` | 模块级 Epic/Feature + 类/方法级 Story |
| 单元测试 | `suite` + `sub_suite` | 类级 |

- API 测试禁用 `suite/sub_suite`，单测禁用 `Epic/Feature/Story`。
- Epic / Feature / Tag 用模块级常量复用（取值来自项目 allure 常量模块，若有），非硬编码、非泛名「XX 平台」：

```python
# 项目 allure 常量（若有，如 constants/allure.py），按项目实际路径/常量名替换
from constants.allure import EPIC_XXX, FEATURE_XXX, TAG_XXX

pytestmark = [
    allure.epic(EPIC_XXX),
    allure.feature(FEATURE_XXX),
    allure.tag(TAG_XXX),
]
```

- 多 Feature 文件（一个文件两个功能）：模块级只挂 `allure.epic`，每个类用 `@allure.feature(...)` 各自标。

## 规则二：Title 必填语义化

- 每个测试方法必填 `@allure.title("...")`，中文语义化描述场景（非 `test_xxx[0]` 裸名）。
- 参数化用 `{}` 占位符（与参数名完全一致）或 `ids`（优先级更高，覆盖占位符），二选一。
- 禁 title 内 `{...}` 字面量（`{x:fmt}` 直接报 `Invalid format specifier`），要表达花括号改写文案或转义。

## 规则三：Severity 必标

- 每方法标 `@allure.severity(...)`，核心业务场景 `CRITICAL`+，边界 / 辅助 `NORMAL` 及以下。
- 项目若有 `@smoke` 自动映射 `CRITICAL`（conftest `pytest_collection_modifyitems`），有则按约定，无则手标。

## 规则四：step 拆分

- 请求级 step 由基建自动产生（见规则五），用例无需为「报告有步骤」手写，本条约束的是业务动作 step。
- 多请求 / 流程 / 循环请求用例必须拆 `with allure.step("..."):`，按业务动作归组，禁整段平铺。
- 每个业务动作至少一个 step，多次请求 / 断言归入对应动作的 step。
- 单接口单断言用例无需业务 step（报告已有请求级 step 兜底）。
- 单用例业务 step ≤5-7，嵌套 ≤2，命名「动词+名词」业务语言（「创建用户」非「调用 create 接口」）。

## 规则五：留痕收口——请求级 step + attach 走工具（APIClient 自动）

- 禁手写 `allure.attach(json.dumps(...))`，attach 走项目 allure 工具：
  - 项目工具如 `attach_json` / `attach_response`，签名按项目实际，参数顺序与默认 name 各项目不同。
  ```python
  from utils.allure_utils import attach_json, attach_response  # 示例，按项目实际路径/签名替换
  attach_json(request.to_payload(), name="创建用户请求")
  attach_response(result)
  ```
- 项目 APIClient（若有）必须自动留痕每次请求 / 响应，且收口为请求级 step。
- attach 挂 step 内，禁裸挂测试级（裸 attach 让报告退化为附件平铺、无步骤结构）：

  ```python
  # APIClient 统一请求出口内（示例，按项目实际工具替换）
  with allure.step(f"{method} {path} → {raw.status_code}"):
      attach_json(request_meta, name="request")
      attach_response(result)
  ```

  收口后任何用例报告都自动有请求步骤结构，用例作者零成本，敏感头脱敏、超长截断照旧。
- 用例里不重复 attach 同一报文（基建已留痕）。
- 关闭自动留痕（纯单测 / 不需报告时，按项目 APIClient 实际 API）。

## 规则六：id 必填唯一稳定

- `@allure.id` 必填，唯一且稳定（不随用例改名变），缺失则同用例不同次运行无法对齐。

## 规则七：报告必须标识环境

- 一份 Allure 报告对应一个被测环境，缺环境标识 = 结果无法归因，跨环境数字不可比。
- 由 `env` fixture 首次加载时写 `allure-results/environment.properties`：
  - 写入安全性：`--clean-alluredir` 在 configure 阶段清理，fixture 内写入安全。

```python
# utils/allure_utils.py
def write_allure_environment(settings: Env, config: pytest.Config) -> None:
    """把环境标识写入 Allure environment.properties。"""
    results = Path(config.getoption("--alluredir") or "allure-results")
    results.mkdir(parents=True, exist_ok=True)
    values = {
        "TEST_ENV": env.name,
        "API_BASE_URL": env.base_url,
        "WEB_BASE_URL": env.web_base_url or "",
        "GIT_BRANCH": os.getenv("CI_COMMIT_REF_NAME", ""),
        "GIT_COMMIT": os.getenv("CI_COMMIT_SHA", ""),
    }
    (results / "environment.properties").write_text(
        "\n".join(f"{k}={v}" for k, v in values.items()), encoding="utf-8"
    )
```

- 调用点在 `env` fixture（见 [environment-config.md](environment-config.md)「conftest 装配与 fixtures」）。
- 不用 `pytest_sessionstart`：会迫使 `pytest unit_tests/` 加载环境配置与密钥。
- 单环境同样返回 `Env`，照常写 `TEST_ENV=local` / `API_BASE_URL`，报告仍可归因。
- 跨环境聚合报告时按 `TEST_ENV` 分组 / 过滤，禁把不同环境结果合成一个通过率。
- 多环境配置整体纪律见 [environment-config.md](environment-config.md)。

## Checklist

- [ ] API 测试 Epic/Feature（模块级常量）+ Story + Title + Severity + id，单测 suite/sub_suite，未混用。
- [ ] 参数化 title 用 `{}` 或 `ids`（二选一），无 `{...}` 字面量。
- [ ] 报告带环境标识（`TEST_ENV` / `API_BASE_URL`，多环境项目含 `WEB_BASE_URL`）。
- [ ] 多请求 / 流程用例按业务动作拆 step，单接口用例靠请求级 step（基建自动）兜底。
- [ ] APIClient 留痕为请求级 step 收口且 attach 挂 step 内，业务 step ≤5-7、嵌套 ≤2。
- [ ] attach 走项目 allure 工具（若有），未手写、未重复 attach。
