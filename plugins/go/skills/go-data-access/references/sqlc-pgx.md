# sqlc + pgx 模板

> 写数据层、配 sqlc、处理事务与批量时读。项目已有生成目录与命名时跟随项目。

## sqlc.yaml（v2）

```yaml
version: "2"
sql:
  - engine: "postgresql"
    queries: "pkg/db/queries/"
    schema: "migrations/"
    gen:
      go:
        package: "db"
        out: "pkg/db/generated"
        sql_package: "pgx/v5"
        emit_json_tags: true
        emit_empty_slices: true
        emit_interface: false
        overrides:
          - column: "issue.details"
            go_type: "encoding/json.RawMessage"
            nullable: true
```

生成命令 pin 版本：

```bash
go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.31.1 generate
```

## 查询文件

```sql
-- name: GetIssue :one
SELECT id, workspace_id, title, status, created_at, updated_at
FROM issue
WHERE id = $1 AND workspace_id = $2 AND deleted_at IS NULL;

-- name: ListIssues :many
SELECT id, workspace_id, title, status, created_at, updated_at
FROM issue
WHERE workspace_id = $1
  AND deleted_at IS NULL
  AND ($2::text IS NULL OR status = $2)
  AND (created_at, id) < ($3::timestamptz, $4::uuid)
ORDER BY created_at DESC, id DESC
LIMIT $5;

-- name: CreateIssue :one
INSERT INTO issue (workspace_id, title, status)
VALUES ($1, $2, $3)
RETURNING id, created_at;

-- name: UpdateIssueStatus :execrows
UPDATE issue
SET status = $3, updated_at = now()
WHERE id = $1 AND workspace_id = $2 AND deleted_at IS NULL;
```

要点：显式列、工作区过滤、游标分页、`execrows` 拿影响行数判冲突。

## 事务

```go
type IssueService struct {
    pool *pgxpool.Pool
    q    *db.Queries
}

func (s *IssueService) Close(ctx context.Context, wsID, issueID string) error {
    tx, err := s.pool.Begin(ctx)
    if err != nil {
        return fmt.Errorf("begin: %w", err)
    }
    defer func() { _ = tx.Rollback(ctx) }() // 提交后返回 ErrTxClosed，可忽略

    q := s.q.WithTx(tx)
    n, err := q.UpdateIssueStatus(ctx, db.UpdateIssueStatusParams{
        ID: issueID, WorkspaceID: wsID, Status: "closed",
    })
    if err != nil {
        return fmt.Errorf("update issue: %w", err)
    }
    if n == 0 {
        return ErrIssueNotFound
    }
    if err := q.InsertActivity(ctx, db.InsertActivityParams{ /* ... */ }); err != nil {
        return fmt.Errorf("insert activity: %w", err)
    }
    if err := tx.Commit(ctx); err != nil {
        return fmt.Errorf("commit: %w", err)
    }
    return nil
}
```

## 批量查询（防 N+1）

```sql
-- name: ListLabelsByIssueIDs :many
SELECT issue_id, label_id
FROM issue_label
WHERE issue_id = ANY($1::uuid[]);
```

```go
labels, err := q.ListLabelsByIssueIDs(ctx, issueIDs)
if err != nil { return nil, fmt.Errorf("list labels: %w", err) }
byIssue := make(map[string][]Label, len(issueIDs))
for _, l := range labels {
    byIssue[l.IssueID] = append(byIssue[l.IssueID], Label{ID: l.LabelID})
}
```

## 批量写

```go
rows := make([][]any, 0, len(items))
for _, it := range items {
    rows = append(rows, []any{it.IssueID, it.LabelID})
}
n, err := pool.CopyFrom(ctx,
    pgx.Identifier{"issue_label"},
    []string{"issue_id", "label_id"},
    pgx.CopyFromRows(rows),
)
```

小批量也可用 `INSERT ... VALUES (...), (...)`。

## 乐观锁

```sql
-- name: UpdateIssueOptimistic :execrows
UPDATE issue
SET title = $3, version = version + 1, updated_at = now()
WHERE id = $1 AND workspace_id = $2 AND version = $4 AND deleted_at IS NULL;
```

```go
n, err := q.UpdateIssueOptimistic(ctx, params)
if err != nil { return fmt.Errorf("update: %w", err) }
if n == 0 { return ErrVersionConflict } // handler 映射 409
```

## 连接池

```go
cfg, err := pgxpool.ParseConfig(dsn)
if err != nil { return nil, fmt.Errorf("parse dsn: %w", err) }
cfg.MaxConns = int32(maxConns)
cfg.MinConns = int32(minConns)
cfg.MaxConnLifetime = time.Hour
cfg.MaxConnIdleTime = 15 * time.Minute
cfg.HealthCheckPeriod = time.Minute

pool, err := pgxpool.NewWithConfig(ctx, cfg)
if err != nil { return nil, fmt.Errorf("connect: %w", err) }
if err := pool.Ping(ctx); err != nil {
    pool.Close()
    return nil, fmt.Errorf("ping: %w", err)
}
```

## 错误判定

```go
if errors.Is(err, pgx.ErrNoRows) {
    return ErrNotFound
}
var pgErr *pgconn.PgError
if errors.As(err, &pgErr) {
    switch pgErr.Code {
    case "23505": // unique_violation
        return ErrConflict
    case "23503": // foreign_key_violation
        return ErrReferenceMissing
    case "40001": // serialization_failure
        return ErrRetryable
    }
}
```

用 SQLSTATE，不比较错误字符串。
