---
name: go-error-handling
description: "Go 错误处理规范。当用户要「Go 错误处理、error 怎么包装、%w、errors.Is、errors.As、自定义错误、panic recover、Go 错误响应映射」或提到 Go 错误设计时使用。"
user-invocable: false
paths:
  - "**/*.go"
---

# Go 错误处理

## 三层分工

| 层 | 职责 | 不做什么 |
| --- | --- | --- |
| 基础设施（store/client） | 返回原始错误，带 SQLSTATE/HTTP 状态等细节 | 不决定 HTTP 状态码、不写用户文案 |
| 业务（service） | 判定业务语义，返回 sentinel/typed error，包装上下文 | 不 log（除真正的异常兜底）、不碰 `http.ResponseWriter` |
| 边界（handler/server） | 映射状态码/code、记录一次日志、返回安全文案 | 不暴露内部错误原文、不重复记同一错误 |

## 包装

- 包装用 `%w` 保留错误链，例如 `fmt.Errorf("load issue %s: %w", id, err)`。
- 包装只加上下文，不写废话：`"load issue"` 有用，`"error occurred"` 无用。
- 同一层只包装一次，每层加一次上下文就够。
- `%v` 只用在确定不再判定的场景，并且明确接受断链。
- 错误消息用小写、不带标点，例如 `fmt.Errorf("open config: %w", err)`。
- 禁吞错：每条错误要么返回要么处理，不要用 `_` 丢弃。

## sentinel 与 typed error

- 只需判定类别时用 sentinel，例如 `ErrNotFound`、`ErrConflict`。
- 要携带字段详情时用 typed error，例如 `ValidationError{Field, Message}`。
- typed error 实现 `Unwrap() error` 指向对应 sentinel，让 `errors.Is` 与 `errors.As` 都成立。
- 业务错误定义在 service 包，handler 用 `errors.Is/As` 映射。
- 禁字符串比较，`err.Error() == "not found"` 文案一改就失效。
- 对外的稳定机器码与内部 sentinel 分开，内部改名不影响契约。

建或改错误体系时必读 [templates.md](references/templates.md)，里面有 sentinel/typed 模板、`Unwrap`、映射函数与 recover 模板；只判已有 sentinel 时看本节就够，不预载。

## 判定

```go
switch {
case errors.Is(err, ErrNotFound):
    // 404
case errors.As(err, &validationErr):
    // 422 + 字段信息
case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
    // 499 / 504 或直接返回
default:
    // 500，记录原始错误
}
```

- `context.Canceled` 不当 500，客户端断开是正常路径。
- 第三方错误（pgx、HTTP client）在边界映射，库类型不泄漏到上层。

## 日志

- 只在边界记录一次：handler/server 记 5xx 与需关注的 4xx，service 不重复记。
- 日志带 `request_id`、操作与关键标识。
- 不打印密码、token、完整敏感字段。
- 禁 log-and-return：中间层 log 又 return，边界再 log，同一错误记两遍。
- 预期内业务错误（404、422）用 info 或 warn 带 code，不到 error 级。
- 用结构化 `slog.ErrorContext(ctx, "msg", "err", err, ...)`，不拼字符串。

## panic / recover

- panic 只用于程序错误（nil 解引用、不可能状态），不用于业务失败。
- 边界必须有 recover：HTTP 中间件、gRPC 拦截器、worker 单任务包装。
- recover 后记录 stack，返回 500 或 `codes.Internal`。
- 库代码不 recover，把 panic 交给调用方决定，库自身 panic 是 bug。
- goroutine 内 panic 会杀进程，worker pool、后台任务这类入口 goroutine 要自带 recover。
- recover 后不假装成功，该失败就失败，该重试就重试。

## 映射

HTTP 映射：

| service 错误 | HTTP 状态码 |
| --- | --- |
| `ErrNotFound` | 404 |
| `ErrConflict` / `ErrVersionConflict` | 409 |
| `ValidationError` | 422 |
| `ErrUnauthorized` | 401 |
| `ErrForbidden` | 403 |
| `ErrRateLimited` | 429 |
| 其他 | 500 |

gRPC 映射：

| service 错误 | gRPC code |
| --- | --- |
| `ErrNotFound` | `codes.NotFound` |
| `ErrConflict` | `codes.Aborted` |
| `ValidationError` | `codes.InvalidArgument` |
| `context.DeadlineExceeded` | `codes.DeadlineExceeded` |
| 其他 | `codes.Internal` |

- 映射集中在一处（`writeServiceError`、`toStatus`），不逐 handler 重复 switch。
- 内部错误对外统一回 `internal error` 加 request_id，细节进日志。
