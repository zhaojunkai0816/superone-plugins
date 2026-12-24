# 断言纪律（响应两层断言 · DB 只读断言）

> 响应断言与 DB 断言统一走项目断言工具（响应示例 `ResponseChecker` 落 `utils/assert_utils.py`，DB 示例 `DbChecker` 落 `utils/db_assert_utils.py`），禁再造散落的 `assert_*`。项目还没有断言工具时先收口建工具，用例只消费。
> 类名/函数族为项目基建示例名，按项目实际替换，agent 运行时 Grep 项目 `utils/` 现状确认。

## 前置：断言自封装层（写测试前先建，禁裸 assert）

## 三层落位

| 层 | 落点 | 职责 | 禁止 |
| --- | --- | --- | --- |
| 通用检查器 | 断言层 `utils/assert_utils.py`（或项目根 `assertions.py`，等价） | `ResponseChecker`：`require_*` 硬断言（HTTP / 业务码 / 文案 / 点分字段 / 列表）+ `check_*` 软断言（pytest-check 汇总）；模板 `assets/assert_utils.py` | 项目里再造第二套 `assert_*` 原语 |
| 领域断言 | `services/*_service.py` | 领域语义方法 `require_<domain>`（如 `require_classify_list`、`require_saved`），内部复用检查器，只用硬断言 | 领域规则散落在 tests 里 |
| 用例编排 | `tests/` | 只做场景编排 + 调通用/领域断言；多检查点用 `check_*` 软断言 | 裸 `assert`（含 `with check: assert`） |

- 先建后用：项目还没有断言层时，先复制模板落地检查器，再写第一条用例，不许「先用裸 assert，以后再说」。
- 已有断言基建包的项目：断言层做适配层 re-export 通用原语 + 信封断言，不重复实现第二套。
- 成功码与信封字段按项目实际（示例 `code` / `message` / `data`，成功码示例 `0`）。
- `is_success` / `require_success` 判业务码，不用 HTTP 状态码判成功。

## 红线

- `tests/` 与 `services/` 禁裸 `assert`，响应结构、业务码、文案、字段、列表长度一律走 `ResponseChecker` / 领域 `require_*` / `check_*`。
- `with check:` 只出现在断言层内部，测试层直接写 `with check: assert` 属裸 assert，调 `check_*` 助手即可。
- 纯逻辑自检例外：`assert len(FRESH_CASES) >= 10` 这类不涉及响应契约的本地自检可保留，在该行或紧邻上一行注释「纯逻辑自检」。
- `unit_tests/` 与 `conftest.py` 不在本红线内。
- Hook `pytest-raw-assert`（ERROR 拦截）：`tests/` / `services/` 的裸 `assert` 被拦截反馈，交付前必须清零或标注纯逻辑自检。

## 反例 → 正例

```python
# ❌ 裸 assert 链：契约变化要改每一处，失败信息也不统一
body = response.json()
assert response.status_code == 200
assert body["code"] == 0, body
assert body["data"]["classifyList"], body
assert len(body["data"]["classifyList"]) == 1, body

# ✅ 硬断言：前置 / 单检查点走 require_*
require_success(response)                                        # 业务码 = 项目成功码
require_http_ok(response)                                        # HTTP 2xx（与业务码分开判）
ResponseChecker(response).require_field_exists("data.classifyList")

# ✅ 软断言：多检查点收集到用例结束汇总
checker = ResponseChecker(response)
checker.check_field_exists("data.classifyList").check_list_length("data.classifyList", 1)

# ✅ 领域断言：Service 暴露语义方法，多个用例复用
service.require_classify_saved(expected=classify_list)
```

## 验收

```bash
# tests/ services/ 不应再有裸 assert（unit_tests/conftest 除外）
grep -rn '^[[:space:]]*assert ' tests/ services/ || true
```

## 响应断言：两层纪律

| 类别 | 函数族（示例） | 行为 | 用在哪 |
| --- | --- | --- | --- |
| 硬断言 | `require_*`（新）/ `assert_api_result_*`（旧，等价） | 失败立即抛 `AssertionError`，Fail-Fast | Service 层前置条件、测试前置 |
| 软断言 | `check_*`（基于 pytest-check） | 失败收集到用例结束统一汇总，不中断 | Testcase 多检查点 |

- 成功判定走项目响应包装类 `is_success`（业务码，示例默认 `0` / `SUCCESS_CODE`），非 HTTP 状态码。
- 软断言失败不触发重跑（见下方规则五）。

## 规则一：Service 层只用硬断言

- Service 成功后用项目硬断言（示例 `assert_api_result_success` / `require_success`，Fail-Fast）。
- 禁 `check_*` 软断言进 Service：前置软断言失败仍继续流，脏数据污染下游。

## 规则二：Testcase 两种调用策略

1. 单接口测试 → 直接调 AO（完全掌控输入，正负向都直调 AO）。
2. 需要前置数据 → 调 Service（Service 已硬断言成功，隐式信任，不重复断言）。
   - 测试文件里的 `_create_*` / `_build_*` 前置辅助方法用 `require_*`（硬）。

## 规则三：require_* vs check_* 方法族

- 硬软两族对称（`require_success` ↔ `check_success`、`require_field_equals` ↔ `check_field_equals`），命名前缀区分是约定本体，具体方法名 Grep 项目断言工具现状。
- 点分路径 `path` 支持 dict / list 混合（`records.0.id`、`data.user.code`）。
- 模块级便捷封装（`require_success(resp)` / `check_failed(resp, code)` / `check_msg_contains(resp, sub)`）返回 resp 便于传参。

## 规则四：负向用例

- 负向用例直调 AO（Service 内部硬断言成功，负向请求走 Service 会被挡掉）。
- 用 `check_failed(expected_code=None)` + `check_msg_contains` / `check_msg_matches`。
- 禁精确等 `message`，后端消息常带动态片段（ID、时间），用 `contains` / 正则。

## 规则五：软断言不重跑

- pytest-check 汇总异常非通信异常类，被 `--only-rerun=<通信异常类>` 排除。
- 业务断言失败只跑一次，`--reruns` 只重试超时/连接/5xx 这类通信异常。

## 规则六：软断言写法约束

- 每个 `check_*` 内部用独立 `with check:` 块包单条断言，互不干扰。
- 软断言只读：不发请求、不改测试上下文、无副作用。
- 单个用例 `check_*` 建议 ≤5-7 条，多了说明用例太杂，应拆。

## DB 只读断言

> pytest 接入 PostgreSQL（示例库型，按项目实际）只读访问，验证接口落库真实状态。DB client 位于 utils 层，与 HTTP 客户端同级，不属于 AO/Service/Factory/Model 四层，Service 不碰 DB。

## 核心原则：只读验证，不替代 API

- DB 断言是只读验证手段，验证接口响应背后真实落库状态，不用于数据准备或清理。
- 数据准备/清理仍走 API/Service（项目既有 fixture 已践行），DB 不写。

## 规则一：何时用 DB 断言（只在 API 不可信/不可见时）

| 场景 | DB 断言点 |
| --- | --- |
| 软删除 | API 返回成功，但 `deleted=1` 只在 DB 可见（API 不返回 deleted） |
| 审计字段 | `created_by`/`updated_at` 通常不返回或部分返回 |
| 状态字段 | 验证 `status` 真实落库（防响应与库不一致） |
| 关联表 | 成员/角色绑定等关系表的落地验证 |
| 计数 | 验证关联行数（如成员数、绑定数） |

- 禁对 API 已可靠返回的字段做冗余 DB 断言（拖慢用例、无增量信息）。

## 规则二：只读红线

- DB 客户端仅 SELECT，查询族方法（示例 `fetch_one` / `fetch_all` / `fetch_scalar` / `count` / `exists`）全是只读。
- 裸 SQL 逃生口 `query()` 强校验 `SELECT`/`WITH` 开头，否则抛异常。
- 标识符（表名/列名）经驱动安全引用（示例 `psycopg.sql.Identifier`），值参数化（`%s`）防注入。
- 禁用 DB 写能力准备前置数据或清理（绕过 API 会掩盖后端校验问题）。

## 规则三：两层纪律（同响应断言）

- 前置条件用 `require_db_*`（硬，Fail-Fast，如「删除前 DB 行必须存在」），多检查点用 `check_db_*`（软，pytest-check 汇总），软断言不重跑同「响应断言」的规则五。

链式用法（`DbChecker` 构造时 fetch 一次，复用行）：

```python
DbChecker(db, "user_table", {"id": user_id}) \
    .require_row_exists() \
    .check_field_equals("status", 0) \
    .check_field_equals("deleted", 1) \
    .check_field_not_null("updated_at")
```

便捷用法（单次检查）：

```python
from utils.db_assert_utils import check_db_field_equals, check_db_row_count  # 示例，按项目实际
check_db_field_equals(db, "user_table", {"id": user_id}, "status", 0)
check_db_row_count(db, "user_table", {"status": 0, "deleted": 0}, expected=1)
```

## 规则四：ID 类型契约（Long 序列化为 string 的项目）

后端 Long 防前端 JS 精度丢失而序列化为 string 的项目（Grep 后端序列化配置确认）：

- API 返回的 `id` 是 string，DB 存 `BIGINT`，驱动转为 Python int。
- `where` 里的 id 必须 `int(api_id)` 转换后再传，否则类型不一致匹配失败：

```python
created_id = int(created["id"])  # API string -> int
DbChecker(db, "user_table", {"id": created_id})  # ✅ int
# ❌ {"id": created["id"]}  string 与 BIGINT 不匹配
```

## 规则五：连接与 skip 机制

- 连接配置由项目统一管理（env/配置文件，按项目实际），不进 git。
- fixture 注入已连接的 client（示例 session 级 `platform_db` / `test_db`，命名按项目）。
- 连不上 DB 时 `pytest.skip`（跳过 DB 断言用例，不影响纯接口测试），不设 autouse、按需注入。
- 后端栈未起时依赖登录 fixture 的用例会 error，DB 断言的价值在后端在跑时体现，属预期。

## 规则六：表结构与字段约定（通用形态）

- 列名一律小写 snake_case（`user_code` / `created_at` / `deleted`），DB 断言字段名用 snake_case。
- API 返回 camelCase（`userCode`）的项目，断言时注意转换：`created["userCode"]` 对比 DB `user_code`。
- 软删除形态：`deleted SMALLINT`（0 未删 / 1 已删），唯一索引含 `deleted` 时断言唯一性带 `AND deleted = 0`。
- CITEXT 等大小写不敏感字段：直接等值比较即可（有无此类字段 Grep 项目 DDL/migration 确认）。
- 审计字段 `created_by` / `updated_by` 通常是业务编码（如 user_code）而非数字 id，按项目 DDL 确认再断。
- 具体表名/库名是项目事实，不进本规范，Grep 项目 migration/DDL 现状获取。

## Checklist

- [ ] 断言层已先建（`ResponseChecker` + 领域 `require_*`），已有基建包的项目走适配层 re-export。
- [ ] `tests/` / `services/` 无裸 `assert`（含 `with check: assert`），纯逻辑自检已注释。
- [ ] Service 层只用硬断言族（无 `check_*`）且不碰 DB。
- [ ] 负向直调 AO + `check_failed` + `check_msg_contains/matches`，不精确等 message。
- [ ] DB 仅 SELECT，断言点选在 API 不可信/不可见场景（软删/审计/状态/关联表）。
- [ ] Long→string 项目 id 用 `int()` 转换，DB 字段名 snake_case 与 API camelCase 区分。
- [ ] DB fixture 按需注入，不设 autouse。
