# go 插件

Go 服务端 / gRPC / CLI / 后台 worker 编码规范 skill 集。跨项目通用、自包含（规则真相源在本插件 skill 与 reference，不读项目本地 rules）。覆盖「怎么写代码」「怎么保证质量」与「怎么验证」。

> **技术基线**：Go 1.26 · 标准库 `net/http` 优先（Go 1.22+ 方法路由）· Chi 为常用轻量路由 · sqlc + pgx v5 · `log/slog` · Prometheus · 标准库 `testing`。项目已有 gin/echo/GORM/database/sql 时按现状适配，不硬套基线。

## 组成

核心必载：

| Skill | 管什么 |
| --- | --- |
| [go-coding-style](skills/go-coding-style/SKILL.md) | 编码方法论：简单优先、显式错误、context 贯穿、包边界与接口归属、服务/CLI/worker 形态确认、分批编码 + 每批 Gate、性能影响评估、注释与需求追踪、陷阱对照 |

按需加载：

| Skill | 管什么 |
| --- | --- |
| [go-api-design](skills/go-api-design/SKILL.md) | HTTP 接口契约：net/http + Chi 路由、请求/响应 DTO、统一错误结构、状态码、分页/游标、幂等键、版本、中间件、WebSocket、优雅停机、OpenAPI |
| [go-grpc](skills/go-grpc/SKILL.md) | gRPC/protobuf：proto 契约与版本、字段编号兼容、buf/protoc 生成、拦截器、`codes`/`status` 错误映射、deadline/metadata、流式、grpc-gateway |
| [go-data-access](skills/go-data-access/SKILL.md) | sqlc + pgx：sqlc 工作流、事务边界、pgxpool、N+1/批量/分页、nullable/JSON 列、乐观锁/软删除、SQL 注入防护、迁移纪律 |
| [go-concurrency](skills/go-concurrency/SKILL.md) | goroutine 生命周期、context 取消、errgroup、channel/sync、worker pool、背压、timer 泄漏、race detector、优雅停机 |
| [go-error-handling](skills/go-error-handling/SKILL.md) | `%w` 包装、sentinel/自定义错误、`errors.Is/As`、边界错误分层、禁重复日志、panic/recover、HTTP/gRPC 错误映射 |
| [go-testing](skills/go-testing/SKILL.md) | 标准库 testing、表驱动、httptest、testutil fixtures、DB 事务回滚/隔离库、共享库并行断言、fake 优先、golden、`-race`、benchmark/fuzz、集成 build tag |
| [go-observability](skills/go-observability/SKILL.md) | slog 结构化日志、级别、request id、脱敏、Prometheus RED/USE 指标、OpenTelemetry 可选、health/readiness |
| [go-performance-profiling](skills/go-performance-profiling/SKILL.md) | pprof（CPU/heap/block/mutex/goroutine）、`go tool pprof`、bench + benchstat、trace、逃逸分析、alloc 取证 |
| [go-cli-worker](skills/go-cli-worker/SKILL.md) | CLI（cobra/pflag/flag、命令结构、配置优先级、退出码、信号）与后台 worker/daemon（生命周期、优雅停机、重试/退避、幂等、at-least-once、outbox、cron、backfill、单实例锁） |

## 技术基线

- **语言**：Go 1.26，模块 `go.mod` 声明 `go` 与 `toolchain`，`go.sum` 入库。
- **Web**：标准库 `net/http`（Go 1.22+ 方法路由）优先；项目用 Chi / gin / echo 时按现状。
- **数据**：sqlc 生成类型安全查询，`pgx/v5` 执行；项目用 GORM / database/sql 时按现状。
- **日志/指标**：`log/slog` 结构化日志；Prometheus 指标；OpenTelemetry 按项目需要。
- **测试**：标准库 `testing` 为主，testify 只在项目已用时跟随；不强制引入。
- **构建/门禁**：`gofmt` / `go vet` / `go build` / `go test -race` 是所有项目的共同下限；staticcheck / golangci-lint / govulncheck 项目有则跑、没有不硬装。

## 为什么没有 lint hook

Go 的机械规则由 `gofmt`、`go vet`、staticcheck、golangci-lint 在写码与 CI 时拦截，比 grep hook 准且可自动修；语义类规范（包边界、context 生命周期、事务、并发安全）靠 skill 对照。本插件不重复造一层模式匹配兜底。
