# go

Go 服务端 / gRPC / CLI / worker 编码规范 skill 集。

## 安装

```bash
claude plugin install go@superone-plugins --scope project
```

## skill

- 核心：`go-coding-style`（编码方法论、包边界、分批编码与每批 Gate、性能影响评估）。
- 专项：`go-api-design`、`go-grpc`、`go-data-access`、`go-concurrency`、`go-error-handling`、`go-testing`、`go-observability`、`go-performance-profiling`、`go-cli-worker`。

技术基线：Go 1.26 · `net/http` 优先 · sqlc + pgx v5 · `log/slog` · 标准库 `testing`。
