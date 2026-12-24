---
name: python-api-design
description: "Python 接口边界设计与契约规范：pydantic v2 请求/响应模型分离、统一错误结构与错误码、分页幂等与版本兼容、OpenAPI 注解即契约。当用户要「Python 接口设计、pydantic 模型、请求响应模型、字段校验、统一错误响应、分页、幂等、FastAPI 接口规范」，或提到 Python API 契约时使用。"
user-invocable: false
paths:
  - "**/*.py"
---

# python-api-design —— Python 接口边界与契约

请求、响应、错误、分页四类边界全部用模型表达，禁裸 dict 跨层（跨层即契约只剩口头约定）。

## 边界模型三件套

每个业务域至少三组模型，禁一个模型同时承担读写：

| 模型 | 用途 | 关键纪律 |
| --- | --- | --- |
| `XxxCreate` / `XxxUpdate` | 写请求 | 字段白名单、`extra="forbid"`、必填/可选明确 |
| `XxxResponse` | 读响应 | 只放允许对外的字段；敏感字段不出现 |
| `XxxQuery` | 查询参数 | 分页/排序/过滤显式声明，不裸收 `dict` |

- 命名用 `XxxCreateRequest` / `XxxResponse` / `XxxQuery`，不用缩写。
- 禁 `extra="allow"` 接收写请求：未知字段被静默写入，是常见越权与脏数据入口。
- 字段描述写进 `Field(description=...)`，OpenAPI 即契约文档。
- 枚举值、取值范围、null 语义必须写进 description。

## 校验放模型，业务放 service

| 校验类型 | 放哪 | 例子 |
| --- | --- | --- |
| 类型/格式/长度/范围 | pydantic 字段约束 | `Field(min_length=1, max_length=64)` |
| 字段间约束 | `@model_validator(mode="after")` | 结束时间晚于开始时间 |
| 依赖外部状态的规则 | service | 用户名唯一、余额充足、状态机合法迁移 |
| 权限 | 依赖/中间件 | 当前用户是否有权操作该资源 |

- 禁在模型校验里查库，模型要保持可独立单测。
- 禁在 service 重复格式校验，模型已挡住。

写边界模型（请求 / 响应 / 查询三件套）时必读 [`references/templates.md`](references/templates.md)，仅对照纪律不加载。

## 统一错误结构

所有业务失败返回同一结构，HTTP 状态码表达类别、响应体 `code` 表达具体业务错误：

```json
{
  "code": "USER_NOT_FOUND",
  "message": "用户不存在",
  "trace_id": "...",
  "details": []
}
```

纪律：

- 错误码按域前缀分段（`USER_` / `ORDER_` / `COMMON_`），稳定不变。
- 前端按 code 分支，不按 message 文案。
- service 只抛 `AppError` 基类，不抛 `HTTPException`。
- 全局异常处理器必备三映射：`AppError` 按业务码响应、校验失败映射 `422` 字段明细、未捕获异常映射 `500` 通用文案不泄漏堆栈。
- message 面向用户，SQL、堆栈、内部 ID 只进日志。
- 禁 `{"success": false, "msg": ...}` 与 `{"code": ...}` 两套错误结构并存。

校验失败的响应结构：

```json
{
  "code": "VALIDATION_ERROR",
  "message": "参数校验失败",
  "trace_id": "...",
  "details": [
    {"field": "email", "message": "value is not a valid email address"}
  ]
}
```

定义错误结构 / 异常基类 / 全局异常处理器时必读 [`references/templates.md`](references/templates.md)，仅对照纪律不加载。

## 分页 / 过滤 / 排序

- 请求统一 `page` / `page_size`（或 `limit` / `offset`），`page_size` 设上限（如 100）。
- 响应统一分页结构：`items` / `total` / `page` / `page_size`，不要让每个接口自定义。
- 过滤参数显式声明在 `XxxQuery` 模型里，不用 `**filters` 透传。
- 排序字段用白名单校验，禁止直接把用户输入拼进 `order_by`。

## 幂等与重试

- 创建类接口支持幂等键（`Idempotency-Key` 头或业务唯一键），重复提交返回同一结果。
- POST 等非幂等操作要在契约里写明。
- 重试只对幂等操作开放。
- 客户端重试与超时策略写进契约文档。

## 版本与兼容

- URL 版本（`/api/v1/...`）或项目既有版本策略，选一种，不混用。
- 加字段是兼容变更。
- 删字段、改类型、改必填是不兼容变更，走新版本或先双写过渡。
- 走法判定：调用方能随发版同步升级（同仓、内部团队）直接开 `/v2`，旧版随后下线。
- 调用方分散无法同步升级（对外契约）先双写过渡，旧版保留至调用方迁移完成再下线。
- 响应模型字段默认值变化也算契约变更，评审时要标出来。
- OpenAPI 快照（`openapi.json`）入库并进 CI 对照（diff 门禁），契约漂移在评审可见。
- 下游消费方（前端类型、自动化测试端点与模型）从同一份 `openapi.json` 快照生成，生成物入库、与快照同提交、禁手改；生成器带 `--check` 门禁（Python 侧可用 `datamodel-code-generator` 产 pydantic v2 模型）。

## FastAPI 注解即契约

- 每个端点 `summary` / `description` 写业务语义。
- 参数与字段 description 写取值与 null 语义。
- `response_model` 必填。
- 错误响应用 `responses={404: {"model": ErrorResponse}}` 声明。
- 内部/调试端点用 `include_in_schema=False` 或独立 router，不进对外契约。
- 认证方式用 `SecurityScheme` 声明（Bearer），不在每个接口手写 header 参数。
- 示例数据进 `json_schema_extra`，禁含真实敏感信息。

## 自查

- [ ] 请求/响应/查询各有模型，写请求 `extra="forbid"`。
- [ ] 响应模型字段白名单，敏感字段未出现。
- [ ] 业务失败走统一错误结构 + 稳定错误码，service 不抛 HTTP 异常。
- [ ] 全局异常处理器已注册，500 不泄漏堆栈。
- [ ] 不兼容变更已识别，版本策略明确。
