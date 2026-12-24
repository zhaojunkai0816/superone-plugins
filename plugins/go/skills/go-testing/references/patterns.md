# Go 测试模板

> 搭测试基础设施，或写 handler、DB、golden、benchmark 测试时读。

## 可复用的 HTTP 断言 helper

```go
type TB interface {
    Helper()
    Fatalf(format string, args ...any)
    Cleanup(func())
}

type Response struct {
    *httptest.ResponseRecorder
    t   TB
    req *http.Request
}

func Call(t TB, h http.HandlerFunc, req *http.Request) *Response {
    t.Helper()
    rec := httptest.NewRecorder()
    h(rec, req)
    return &Response{ResponseRecorder: rec, t: t, req: req}
}

func (r *Response) Want(status int) *Response {
    r.t.Helper()
    if r.Code != status {
        r.t.Fatalf("%s %s: want %d, got %d: %s",
            r.req.Method, r.req.URL.RequestURI(), status, r.Code, r.Body.String())
    }
    return r
}

func (r *Response) JSON(v any) *Response {
    r.t.Helper()
    if err := json.Unmarshal(r.Body.Bytes(), v); err != nil {
        r.t.Fatalf("decode response: %v: %s", err, r.Body.String())
    }
    return r
}
```

## Chi 路由参数

```go
func withURLParams(req *http.Request, kv ...string) *http.Request {
    rctx := chi.NewRouteContext()
    for i := 0; i < len(kv); i += 2 {
        rctx.URLParams.Add(kv[i], kv[i+1])
    }
    return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}
```

## DB fixture

```go
func TestIssueClose(t *testing.T) {
    db := testutil.NewDB(t) // 项目 helper：迁移 + 清理
    issue := testutil.InsertIssue(t, db, testutil.Issue{Status: "open"})

    svc := service.NewIssueService(db)
    if err := svc.Close(context.Background(), issue.WorkspaceID, issue.ID); err != nil {
        t.Fatalf("Close: %v", err)
    }

    got := testutil.GetIssue(t, db, issue.ID)
    if got.Status != "closed" {
        t.Fatalf("status = %q, want closed", got.Status)
    }
}
```

- 项目有 `isolated_db`、`dbfx` 这类 helper 时优先用。
- 没有就自己封一个 `NewDB(t)`，内部做迁移与 `t.Cleanup` 清理。
- 共享库并行时断言自己的 ID：

```go
rows := listPendingForIDs(t, db, issue.ID)
if len(rows) != 1 { ... } // 不用「全表 pending 数」
```

## fake store

```go
type fakeIssueStore struct {
    issues map[string]*Issue
    err    error
}

func (f *fakeIssueStore) Get(_ context.Context, id string) (*Issue, error) {
    if f.err != nil {
        return nil, f.err
    }
    it, ok := f.issues[id]
    if !ok {
        return nil, ErrNotFound
    }
    return it, nil
}
```

只实现接口用到的方法，错误路径用 `err` 字段控制。

## golden 文件

```go
var update = flag.Bool("update", false, "update golden files")

func checkGolden(t *testing.T, name string, got []byte) {
    t.Helper()
    path := filepath.Join("testdata", name)
    if *update {
        if err := os.WriteFile(path, got, 0o644); err != nil {
            t.Fatalf("update golden: %v", err)
        }
        return
    }
    want, err := os.ReadFile(path)
    if err != nil {
        t.Fatalf("read golden: %v", err)
    }
    if !bytes.Equal(got, want) {
        t.Fatalf("golden mismatch (-want +got):\n%s", diff(want, got))
    }
}
```

运行 `go test ./... -update` 显式更新，不自动写。

## 基准与 benchstat

```go
func BenchmarkListIssues(b *testing.B) {
    db := benchDB(b)
    b.ResetTimer()
    b.ReportAllocs()
    for i := 0; i < b.N; i++ {
        if _, err := listIssues(context.Background(), db, "ws", 100); err != nil {
            b.Fatal(err)
        }
    }
}
```

```bash
go test -run '^$' -bench BenchmarkListIssues -benchmem -count=6 ./... > old.txt
# 改动后
go test -run '^$' -bench BenchmarkListIssues -benchmem -count=6 ./... > new.txt
benchstat old.txt new.txt
```

## fuzz

```go
func FuzzDecodeIssue(f *testing.F) {
    f.Add([]byte(`{"title":"x"}`))
    f.Fuzz(func(t *testing.T, data []byte) {
        var req createIssueRequest
        if err := json.Unmarshal(data, &req); err != nil {
            return
        }
        _ = req
    })
}
```

发现 panic 的输入自动写入 `testdata/fuzz/`，把种子提交入库。

## 集成测试

```go
//go:build integration

package store_test

func TestIssueStoreIntegration(t *testing.T) {
    dsn := os.Getenv("TEST_DATABASE_URL")
    if dsn == "" {
        t.Skip("TEST_DATABASE_URL not set")
    }
    // ...
}
```

```bash
go test -tags integration ./...
```

## 覆盖率

```bash
go test -coverprofile=coverage.out ./...
go tool cover -func=coverage.out
```
