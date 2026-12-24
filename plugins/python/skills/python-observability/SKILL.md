---
name: python-observability
description: "Python 服务端可观测规范（FastAPI）：logging/structlog 统一门面、trace_id 贯穿、访问与错误日志、PII 脱敏、Prometheus 指标、OpenTelemetry 埋点边界。当用户要「Python 日志规范、logging 配置、structlog、结构化日志、trace_id、访问日志、Prometheus、OpenTelemetry、日志脱敏、打日志」或提到 Python 可观测时使用。"
user-invocable: false
paths:
  - "**/*.py"
---

# python-observability —— Python 服务端可观测

Python 服务端统一 stdlib `logging` 门面 + structlog 结构化输出，日志、指标、追踪不各写各的。

## 日志门面

- 每个模块顶部 `logger = logging.getLogger(__name__)`，不用 root logger、不传字符串模块名。
- 业务代码只用 `logger.info/warning/error/exception`，禁 `print`（ruff `T20` 拦截）。
- 参数用惰性占位符：`logger.info("user created id=%s", user.id)`，禁 f-string / `%` 预拼接。
- 异常用 `logger.exception(...)` 或 `logger.error(..., exc_info=True)`，不只打 `str(e)`。
- 一条日志一个事件，不拼行，不打整个对象的 `repr()`。

## 配置收口

logging 配置完整模板见 [`references/observability-templates.md`](references/observability-templates.md)，初始化日志配置时必读，仅写业务日志不加载。

- 配置在应用启动时执行一次，禁 import 时 `basicConfig()`（测试/多 worker 行为不可控）。
- 生产输出 JSON（structlog 或自定义 formatter），本地输出可读文本。
- 同一份配置按环境切换。
- 第三方库日志级别单独压，`httpx` / `sqlalchemy.engine` 默认不开 DEBUG。
- 级别语义：

| DEBUG | INFO | WARNING | ERROR | CRITICAL |
| --- | --- | --- | --- | --- |
| 本地排查 | 关键业务事件 | 可恢复异常 | 需人工介入 | 服务不可用 |

不要什么都用 INFO。

## trace_id 贯穿

TraceIdFilter / TraceIdMiddleware 完整实现见 [`references/observability-templates.md`](references/observability-templates.md)，接入 trace 时必读，仅排查问题不加载。

- trace_id 优先取上游 `X-Trace-Id`，没有则新建，响应头回传方便前后端对账。
- 存取用 `contextvars`，不把 trace_id 当参数层层传。
- 线程池/异步任务里显式复制 context：`contextvars.copy_context().run(...)`。
- 日志 filter 从 contextvar 注入每条日志，错误响应也带 trace_id（见 `python:python-api-design`）。
- 后台任务/队列消费要继承或新建 trace_id，并在日志里标明。
- 模板用 `BaseHTTPMiddleware` 图直观可读，高频热点路径可改纯 ASGI 中间件（每请求多一层流式包装），trace_id 语义不变。

## 访问日志

- 记录：方法、路径（不含 query 里的敏感参数）、状态码、耗时、trace_id、客户端 IP（按需）。
- 不记录：请求体、响应体、Authorization、Cookie、密码、token。
- 5xx 单独告警。
- 4xx 按错误码聚合看趋势，不当异常处理。
- 慢请求阈值（如 >1s）单独打 WARNING，便于定位性能问题。

## 错误日志

- 未捕获异常在全局 handler 里 `logger.exception`，带 trace_id + 路径 + 关键业务标识（如 user_id），不带请求体全文。
- 已知业务异常（`AppError`）按级别打：客户端错误 `INFO/WARNING`，服务端错误 `ERROR`。
- 同一异常只在边界打一次，service 与 handler 不重复打，避免日志风暴。
- 异常链保留：`raise X from e`，日志里 `exc_info` 完整。

## PII 与敏感数据

- 日志/指标/trace attribute 里禁出现：密码、token、身份证、手机号全量、银行卡、密钥、完整请求体。
- 需要定位时打脱敏值：`phone=138****1234`、`user_id=<内部 id>`。
- pydantic 敏感字段用 `SecretStr`，序列化默认不输出。
- 自定义 `__repr__` 不打印密钥。
- 脱敏用 filter/processor 统一做，不靠每个调用点自觉。

## 指标

- 用 `prometheus-fastapi-instrumentator` 暴露 `/metrics`（或项目既有方案），至少含：请求数、延迟分布、错误率、依赖健康。
- 业务指标按需加：订单创建数、支付成功率。
- 指标标签低基数，不用 `user_id` / `trace_id` 当 label。
- `/metrics` 端点不对外网暴露，走内网/鉴权。

## 追踪（可选）

- 已接入 OpenTelemetry 时，FastAPI / httpx / SQLAlchemy 用官方 instrumentation 自动埋点，不手写 span 满天飞。
- 自定义 span 只加在关键业务链路（跨服务调用、重任务），span attribute 同样遵守 PII 纪律。
- 未接入不强行引入，先把日志 + trace_id + 指标做扎实。

## 自查

- [ ] 无 `print`，模块级 logger 用 `__name__`。
- [ ] 日志用惰性占位符，无 f-string 预拼接。
- [ ] 异常用 `logger.exception` / `exc_info=True`，保留 traceback。
- [ ] trace_id 从入口贯穿到下游与响应头，日志自动注入。
- [ ] 访问日志不含请求体/敏感头，慢请求有单独信号。
- [ ] 敏感字段脱敏统一做，SecretStr 未泄漏。
- [ ] 指标标签低基数，`/metrics` 不暴露公网。
