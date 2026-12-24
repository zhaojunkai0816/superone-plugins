# 错误体系模板

> 建立或改造项目错误体系时读，已有模式时跟随项目。

## sentinel + typed error

```go
package service

import "errors"

var (
    ErrNotFound        = errors.New("not found")
    ErrConflict        = errors.New("conflict")
    ErrVersionConflict = errors.New("version conflict")
    ErrUnauthorized    = errors.New("unauthorized")
    ErrForbidden       = errors.New("forbidden")
    ErrRateLimited     = errors.New("rate limited")
)

type ValidationError struct {
    Field   string
    Message string
}

func (e *ValidationError) Error() string {
    return e.Field + ": " + e.Message
}

func (e *ValidationError) Unwrap() error { return ErrInvalidInput }

var ErrInvalidInput = errors.New("invalid input")
```

`Unwrap` 让 `errors.Is(err, ErrInvalidInput)` 与 `errors.As(*ValidationError)` 都成立。

## service 返回

```go
func (s *IssueService) Get(ctx context.Context, wsID, id string) (*Issue, error) {
    row, err := s.q.GetIssue(ctx, db.GetIssueParams{ID: id, WorkspaceID: wsID})
    if err != nil {
        if errors.Is(err, pgx.ErrNoRows) {
            return nil, fmt.Errorf("get issue %s: %w", id, ErrNotFound)
        }
        return nil, fmt.Errorf("get issue %s: %w", id, err)
    }
    return toIssue(row), nil
}
```

- 已知错误映射到 sentinel，未知错误原样包装。
- 不在这里写「issue 不存在」这种用户文案。

## HTTP 映射

```go
func writeServiceError(w http.ResponseWriter, r *http.Request, err error) {
    var ve *service.ValidationError
    switch {
    case errors.Is(err, context.Canceled):
        return // 客户端断开，不写响应
    case errors.Is(err, context.DeadlineExceeded):
        writeError(w, r, http.StatusGatewayTimeout, "timeout", "request timed out")
    case errors.Is(err, service.ErrNotFound):
        writeError(w, r, http.StatusNotFound, "not_found", "resource not found")
    case errors.Is(err, service.ErrUnauthorized):
        writeError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
    case errors.Is(err, service.ErrForbidden):
        writeError(w, r, http.StatusForbidden, "forbidden", "not allowed")
    case errors.Is(err, service.ErrVersionConflict), errors.Is(err, service.ErrConflict):
        writeError(w, r, http.StatusConflict, "conflict", "resource conflict")
    case errors.Is(err, service.ErrRateLimited):
        w.Header().Set("Retry-After", "1")
        writeError(w, r, http.StatusTooManyRequests, "rate_limited", "too many requests")
    case errors.As(err, &ve):
        writeError(w, r, http.StatusUnprocessableEntity, "invalid_input", ve.Message)
    default:
        slog.ErrorContext(r.Context(), "unhandled error",
            "err", err, "request_id", requestIDFrom(r.Context()))
        writeError(w, r, http.StatusInternalServerError, "internal_error", "internal error")
    }
}
```

## gRPC 映射

```go
func toStatus(err error) error {
    var ve *service.ValidationError
    switch {
    case errors.Is(err, context.Canceled):
        return status.Error(codes.Canceled, "canceled")
    case errors.Is(err, context.DeadlineExceeded):
        return status.Error(codes.DeadlineExceeded, "deadline exceeded")
    case errors.Is(err, service.ErrNotFound):
        return status.Error(codes.NotFound, "not found")
    case errors.Is(err, service.ErrConflict), errors.Is(err, service.ErrVersionConflict):
        return status.Error(codes.Aborted, "conflict")
    case errors.As(err, &ve):
        return status.Error(codes.InvalidArgument, ve.Message)
    default:
        slog.Error("unhandled grpc error", "err", err)
        return status.Error(codes.Internal, "internal error")
    }
}
```

## worker 单任务 recover

```go
func safeHandle(ctx context.Context, job Job) (err error) {
    defer func() {
        if rec := recover(); rec != nil {
            err = fmt.Errorf("panic handling job %s: %v", job.ID, rec)
            slog.ErrorContext(ctx, "job panic", "job_id", job.ID, "panic", rec,
                "stack", string(debug.Stack()))
        }
    }()
    return handle(ctx, job)
}
```

## 错误聚合（批量）

```go
var errs []error
for _, item := range items {
    if err := process(item); err != nil {
        errs = append(errs, fmt.Errorf("item %s: %w", item.ID, err))
    }
}
return errors.Join(errs...)
```

「部分失败」场景用 `errors.Join` 聚合，首错即停用 errgroup。

## 反模式

- `if err != nil { return fmt.Errorf("failed: %v", err) }`：断链。
- `if err != nil { log.Println(err); return nil }`：吞错。
- `if err != nil { log.Println(err); return err }`：中间层重复记。
- `return errors.New(err.Error())`：丢链、丢类型。
- `panic(err)` 表达业务失败。
- `if err.Error() == "not found"`：文案比较。
- 把 `context.Canceled` 打成 500 并记 error 日志，客户端正常断开会刷爆日志。
