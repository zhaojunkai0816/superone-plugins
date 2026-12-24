# proto 契约与错误映射

> 设计或评审 proto、排查 gRPC 错误时读。

## proto 骨架

```proto
syntax = "proto3";

package issue.v1;

option go_package = "example.com/server/gen/issue/v1;issuev1";

import "google/protobuf/timestamp.proto";

message Issue {
  string id = 1;
  string workspace_id = 2;
  string title = 3;
  IssueStatus status = 4;
  google.protobuf.Timestamp created_at = 5;
  google.protobuf.Timestamp updated_at = 6;

  reserved 7, 8;
  reserved "legacy_assignee";
}

enum IssueStatus {
  ISSUE_STATUS_UNSPECIFIED = 0;
  ISSUE_STATUS_OPEN = 1;
  ISSUE_STATUS_CLOSED = 2;
}

service IssueService {
  rpc GetIssue(GetIssueRequest) returns (GetIssueResponse);
  rpc ListIssues(ListIssuesRequest) returns (ListIssuesResponse);
  rpc WatchIssues(WatchIssuesRequest) returns (stream IssueEvent);
}
```

## 兼容规则

| 变更 | 兼容 | 处理 |
| --- | --- | --- |
| 加字段 | 是 | 新编号 |
| 删字段 | 是 | `reserved` 编号与名 |
| 改字段名 | 是（二进制兼容） | JSON/网关可见，谨慎 |
| 改字段编号 | 否 | 禁止 |
| int32 → int64 | 是（wire） | 但语义/客户端需评估 |
| 改枚举值编号 | 否 | 新增值，不复用 |
| 改 RPC 方法签名 | 否 | 新方法 + 弃用旧方法 |

## buf 配置

```yaml
# buf.yaml
version: v2
modules:
  - path: proto
lint:
  use:
    - STANDARD
breaking:
  use:
    - FILE
```

```yaml
# buf.gen.yaml
version: v2
plugins:
  - local: protoc-gen-go
    out: gen
    opt: paths=source_relative
  - local: protoc-gen-go-grpc
    out: gen
    opt: paths=source_relative
```

CI：

```bash
buf lint
buf breaking --against '.git#branch=main'
buf generate
git diff --exit-code
```

## 服务端错误映射

```go
func (s *issueServer) GetIssue(ctx context.Context, req *pb.GetIssueRequest) (*pb.GetIssueResponse, error) {
    issue, err := s.svc.Get(ctx, req.GetId())
    if err != nil {
        return nil, toStatus(err, "issue")
    }
    return &pb.GetIssueResponse{Issue: toProto(issue)}, nil
}

func toStatus(err error, domain string) error {
    switch {
    case errors.Is(err, ErrNotFound):
        return status.Error(codes.NotFound, "not found")
    case errors.Is(err, ErrConflict):
        return status.Error(codes.Aborted, "conflict")
    case errors.Is(err, ErrInvalidInput):
        return status.Error(codes.InvalidArgument, err.Error())
    default:
        return status.Error(codes.Internal, "internal error")
    }
}
```

需要稳定业务码时：

```go
st := status.New(codes.FailedPrecondition, "issue is locked")
st, _ = st.WithDetails(&errdetails.ErrorInfo{
    Reason: "ISSUE_LOCKED",
    Domain: "issue",
})
return st.Err()
```

## 拦截器

```go
srv := grpc.NewServer(
    grpc.ChainUnaryInterceptor(
        recoveryInterceptor,
        requestIDInterceptor,
        loggingInterceptor(log),
        authInterceptor(tokens),
    ),
    grpc.ChainStreamInterceptor(
        streamRecoveryInterceptor,
        streamAuthInterceptor(tokens),
    ),
)
```

- recovery 必须最外层，panic 转 `codes.Internal`。
- 认证拦截器把身份放进 ctx，业务方法从 ctx 取，不信任请求体。
- 日志记录 method、code、latency、request id。
- 不记录 message 敏感内容。

## 客户端 deadline

```go
ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
defer cancel()
resp, err := client.GetIssue(ctx, &pb.GetIssueRequest{Id: id})
if status.Code(err) == codes.DeadlineExceeded {
    // 降级或重试（幂等读）
}
```

- 超时值来自配置，不硬编码在各调用点。
- 重试只对幂等方法，带退避与上限，避免重试风暴。
