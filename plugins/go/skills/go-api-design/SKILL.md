---
name: go-api-design
description: "Go HTTP 接口契约设计与中间件纪律。当用户要「设计 Go 接口、写 HTTP handler、Chi 路由怎么组织、Go 错误响应、Go 分页、Go 幂等、Go 中间件、Go WebSocket、Go 优雅停机、Go OpenAPI」或提到 Go REST 接口契约时使用。"
user-invocable: false
paths:
  - "**/handler/**"
  - "**/api/**"
  - "**/router*.go"
---

# Go HTTP 接口契约

本 skill 定契约形态与中间件纪律。handler 只做传输层，不写业务分支，也不直接碰 SQL（数据访问加载 `go:go-data-access`）。

## 路由与分层

- 标准库优先：Go 1.22+ 的 `http.ServeMux` 已支持方法与路径参数，简单服务不引框架。
- 需要中间件链、路由组或子路由时选 `chi/v5`。
- 项目已用 gin/echo 就跟随，不在同一服务混两套路由。
- handler 只做传输层：解析校验请求，调 service，写响应；不直接碰 SQL、不写业务分支。
- 路由表集中在 `router.go`，handler 挂在构造函数注入的依赖对象上。
- HTTP 方法只用 GET 与 POST：查询用 GET（无副作用、可缓存），创建 / 更新 / 删除 / 状态迁移 / 批量等一切写操作用 POST；禁 PUT / PATCH / DELETE，动作走子资源（`POST /orders/{id}/cancellation`、`POST /orders/{id}/deletion`）。

设计新接口或评审契约前，逐项过 [http-contract.md](references/http-contract.md) 的检查表；只改单个 handler 时按正文，不预载。

## 请求与响应 DTO

- 请求、响应各用独立 struct，字段带 `json` 标签。
- 禁把 sqlc row 或 ORM model 直接当响应体。
- 请求校验在 handler 做：必填、格式、长度、枚举先过再进 service，错误返回字段级信息。
- 响应显式构造，不用 `json.Marshal(map[string]any)` 拼。
- 可选字段用指针或 `omitempty`，契约写清「缺省」与「值为 null」的语义。
- 时间用 RFC3339 UTC 字符串，ID 用字符串传输，内部整数主键不进契约。

## 错误结构

统一错误响应示例：

```json
{ "error": { "code": "issue_not_found", "message": "issue not found", "request_id": "..." } }
```

- 状态码表达类别：400 参数、401 未认证、403 无权限、404 不存在、409 冲突、422 语义错误、429 限流、500 内部。
- 业务 `code` 是机器可读的稳定标识，`message` 可以改。
- 禁把 SQL 与内部错误原文返回给客户端。
- 错误映射集中：service 返回 typed error，handler 在一处映射到状态码与 code，不逐 handler 手写 switch。
- 响应头与错误体都带 `request_id`，方便对日志。

搭统一错误结构与 service 映射时，取 [templates.md](references/templates.md) 的「统一错误」模板（`writeError` 与 `writeServiceError`）；只对齐一个错误码时按正文。

## 分页与列表

- 分页优先游标：`?cursor=<opaque>&limit=N`，游标对客户端不透明。
- offset 分页只用于数据量小、需要跳页的场景。
- 响应带 `total` 只在能低成本计数时提供。
- limit 由服务端 clamp，默认 20、最大 100，不信任客户端。
- 列表用 `next_cursor` 为空表示结束，不靠「返回条数小于 limit」推断。
- 列表项关联数据要么批量预取，要么明确为子资源接口，不在契约层藏 N+1。

## 幂等与并发

- 创建类接口支持 `Idempotency-Key` 头，服务端存 key 与结果，重复请求返回同一结果。
- 更新带 `version` / `If-Match`，冲突返回 409，不静默覆盖。
- 重复提交防护靠服务端幂等或去重，前端禁用按钮只是体验。
- 重复删除返回 204 还是 404 要在契约里定死，不能这次 500 下次 204。

## 版本与兼容

- URL 版本用 `/api/v1/...` 或项目既有前缀，不轻易加 v2。
- 删字段、改类型是破坏性变更，走新版本或弃用周期。
- 服务端解码要么不因未知字段失败，要么明确拒绝并写进文档。
- 客户端对未知枚举要有 fallback。
- 弃用走 `Deprecation` / `Sunset` 响应头加文档，不静默删。

## 中间件

常见顺序（外到内）：`RequestID → RealIP → Logger → Recoverer → Timeout → CORS → Auth → RateLimit → Handler`。

- 顺序即语义：Recoverer 必须包住会 panic 的内层，Auth 在 RateLimit 前才能按用户维度限流。
- Recoverer 把 panic 转成 500 并记含 stack 的日志，不让进程挂。
- RequestID 在入口生成或透传，进日志与响应头。
- Timeout 用 `http.TimeoutHandler` 或 `context.WithTimeout`，防慢请求占满连接。
- 认证与授权分离。
- 工作区/租户上下文从 token 或头解析后注入 ctx，不信任请求体。
- CORS 显式白名单，不用 `*` 配凭据；自定义响应头加到 `ExposedHeaders`。
- 限流按用户、IP 或租户维度，超限返回 429 与 `Retry-After`。

## WebSocket / 长连接

- 升级握手前完成鉴权，复用认证中间件，token 不放 query 明文。
- 读与写各用一个 goroutine；写用 channel 串行化，避免并发写连接。
- `SetReadDeadline` 加 ping/pong 心跳，断线可感知并清理。
- 发送缓冲有界，满了就断开慢客户端，不无限堆积。
- 服务端主动关闭先发 close frame，等对端回应；连接池与订阅在 `defer` 清理。

## 优雅停机

```go
srv := &http.Server{
    Addr:              addr,
    Handler:           router,
    ReadHeaderTimeout: 5 * time.Second,
    ReadTimeout:       30 * time.Second,
    WriteTimeout:      30 * time.Second,
    IdleTimeout:       120 * time.Second,
}
go func() { _ = srv.ListenAndServe() }()
<-ctx.Done()
shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
defer cancel()
_ = srv.Shutdown(shutdownCtx)
```

- 四类超时必须齐（ReadHeaderTimeout、Read、Write、Idle），慢连接可耗尽服务。
- `Shutdown` 等待在途请求，超时后再 `Close` 强制断开。
- 后台任务、数据库连接、消息消费者按同一 ctx 收口。

写启动与停机入口时，取 [templates.md](references/templates.md) 的「优雅停机」完整 `run` 函数与启动错误回传；只调超时常量时按正文。

## OpenAPI（可选）

- 项目已有 OpenAPI 生成（swag、ogen 或手写）就跟随既有方式；小服务没有生成时不必引入。
- 契约以代码 DTO 为准，文档是投影；改 DTO 必须同步更新注解与文档。
- 生成物入库或 CI 校验二选一，不双轨。

## 产出前自查

- [ ] 请求与响应 DTO 独立于 DB 类型，时间、ID、可选字段语义明确。
- [ ] 错误结构统一，状态码与业务 code 稳定，内部错误不外泄。
- [ ] 列表有分页与 limit 上限，游标不透明。
- [ ] 写操作有幂等或乐观锁，重复删除语义明确。
- [ ] 中间件顺序合理，panic 有 recover，四类超时与优雅停机到位。
- [ ] 长连接有读写分离、心跳、背压与清理。
