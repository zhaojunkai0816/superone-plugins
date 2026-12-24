---
name: go-observability
description: "Go 服务可观测性纪律。当用户要「Go 日志、slog、request id、Go 脱敏、Prometheus 指标、RED/USE、OpenTelemetry、health check、readiness」或提到 Go 服务可观测时使用。"
user-invocable: false
paths:
  - "**/logger/**"
  - "**/metrics/**"
  - "**/middleware/**"
---

# Go 可观测性

## 日志：log/slog

- 统一用 `log/slog`，禁 `log.Printf` / `fmt.Println` 混用。
- logger 从构造函数注入，默认实例只在 `main` 设一次；子 logger 用 `With("component", "issue")` 派生，不每条重复传常量字段。
- 用 `InfoContext` / `ErrorContext` 带 ctx，handler 从 ctx 取 request id 与 trace id。
- 字段用键值对，不拼进 message；message 写稳定短句，可变内容进字段。
- 级别按语义选：debug 记细节、info 记业务事件、warn 记可恢复、error 只记需人工处理的失败。error 级只留需人响应的失败，禁把校验拒绝、404 记成 error 抬高告警噪声。
- 一个事件只记一条日志，禁在循环里逐行刷 info。
- 同一错误只记一次：handler 记了 error，中间件就不再记，否则一条失败变两条。
- 搭日志基础设施时读 [templates.md](references/templates.md)，只改动一处不预载。

## 日志内容

- 必带 component、request_id（请求路径）、trace_id（有 OTel 时）与关键业务 ID。
- 脱敏清单：密码、token、cookie、完整手机号、身份证、银行卡，以及请求体里的敏感字段，一律不落日志。
- 请求体、响应体、SQL 全量参数、文件内容不入日志，只记 ID、长度或哈希。
- 错误用 `"err", err` 字段，禁 `err.Error()` 拼字符串，保留错误链可取。
- 高频 debug 按比例采样，error 不采样，同类告警聚合。
- 字段用白名单而不是事后正则脱敏，新增字段默认不落，评审后再加入。

## request id / trace

- 入口生成或透传 `X-Request-ID` / `traceparent`，放进 ctx 并写回响应头；不写回响应头，用户报障时拿不到 id 关联日志。
- 中间件把带 request id 的 logger 塞进 ctx，跨 goroutine 传 ctx，不用包级变量。
- request_id 与 trace_id 分开记，不互相顶替；日志同时带两者，指标不带高基数 id。
- 跨服务有 OpenTelemetry 就用 trace id 关联，没有就透传 request id 到下游 header。
- 异步任务从消息或任务里恢复 trace id，不新开孤立 id，否则链路在入队处断。
- 中间件顺序上，request id 生成要在日志与 recover 之前，缺 id 的日志无法追踪。

## 指标：Prometheus

- 请求型服务选 RED（Rate、Errors、Duration），资源型选 USE（Utilization、Saturation、Errors）。
- 标签只用有界值：`method`、`route`（路由模板）、`status`；禁用户 ID、原始 URL、错误消息当标签，原始 URL 每个路径一段时序，基数会爆炸。
- 直方图桶按业务定，HTTP 常用 5ms、10ms、25ms、50ms、100ms、250ms、500ms、1s、2.5s、5s，要覆盖 SLO 阈值两侧，才能判断延迟是否达标。
- metric 在包级用 `promauto` / `MustRegister` 注册一次，禁每请求新建。
- `/metrics` 只在内网或独立端口暴露，不挂公网业务路由。
- duration 单位固定 `_seconds`，同一指标不混毫秒。
- 池指标给 Acquired、Idle、Total、AcquireDuration，用来判断是否饱和。
- 新增指标或池埋点时读 [templates.md](references/templates.md)，只改动一处不预载。

## health / readiness

- liveness 进程活着就回 200，不查下游；查 DB 会在依赖抖动时重启全部副本，放大故障。
- readiness 要关键依赖（DB、缓存、必要下游）可用才回 200。
- `/healthz` 与 `/readyz` 分开路径，一个端点不兼两义。
- 探活超时 1 到 2 秒，失败快速返回，不阻塞启动。
- DB 连接池 `Ping` 失败时 readiness 非 200，liveness 仍 200。
- readiness 逐请求串行 Ping 全部依赖会在大促打满下游，应缓存结果或读池状态。

## 请求链路串联

串起来才算可观测，单点齐全不等于能定位。

1. 请求进入，入口中间件生成或透传 request id 与 traceparent，写回响应头。
2. 日志中间件把 request id 塞进 ctx，业务日志自动带 component、request_id、trace_id。
3. handler 记业务事件，错误只记一次；中间件记访问日志（method、route、status、duration_ms）。
4. 指标中间件用同一 route 模板计数并观察时延，标签与日志 route 一致。
5. 依赖状态进 readiness，不就绪就摘流量，liveness 不动。
6. 异步任务从消息恢复 trace id，沿用同一条链。

完成判据：给定一个 request_id，能同时查到它的访问日志、业务日志、metric 时序与 trace span；readiness 失败时 liveness 仍为 200。

## OpenTelemetry（可选）

- 项目已有 OTel 就跟随：`otelhttp` / `otelgrpc` 中间件、span 命名与属性规范。
- 小服务不必引入，request id、结构化日志、Prometheus 已覆盖多数定位需求。
- 采样率按环境配，生产低采样、错误全采；采样只在一处配（tracer 或 collector），日志与 trace 口径对齐，否则关联断链。
- span 属性只放 ID 与枚举，不放对象与敏感值。
