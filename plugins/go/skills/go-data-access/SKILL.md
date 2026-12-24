---
name: go-data-access
description: "Go 数据访问纪律。当用户要「写 Go 数据层、sqlc 怎么用、pgx 事务、Go 迁移、并发建索引、Go 乐观锁、Go 软删除」或提到 Go 数据库访问时使用。"
user-invocable: false
paths:
  - "**/sqlc.yaml"
  - "**/migrations/**"
  - "**/store/**"
  - "**/repo/**"
  - "**/db/**"
---

# Go 数据访问纪律

数据库设计与零停机方案归 `db:db-design-migration`，本 skill 只管 Go 侧的数据访问操作纪律。

## 先确认项目形态

```bash
test -f sqlc.yaml && sed -n '1,60p' sqlc.yaml
ls internal/store internal/repo pkg/db 2>/dev/null
grep -n "pgxpool.New\|sql.Open\|gorm.Open" -r internal cmd | head
```

- 基线组合是 sqlc 加 pgx。
- 项目已用 database/sql、GORM 或 ent 就跟随，不要在同一服务混用两套 ORM。
- 确认迁移 runner 是哪一套：`cmd/migrate`、goose、golang-migrate 或 atlas。

## sqlc 工作流

1. 在 `pkg/db/queries/*.sql` 写查询，用 `-- name: ListIssues :many` 这样的注释声明生成目标。
2. 让 `sqlc.yaml` 的 `schema` 指向迁移目录，`sql_package` 用 `pgx/v5`。
3. 跑 `sqlc generate` 并 pin 版本，例如 `go run github.com/sqlc-dev/sqlc/cmd/sqlc@vX.Y.Z generate`。
4. 生成目录 `pkg/db/generated/` 禁手改，只由生成器写；CI 用 `git diff --exit-code` 拦生成漂移。
5. 改表结构时先改迁移，再改查询，再生成；顺序反了生成会失败。

- 查询按动词命名：`GetIssue`、`ListIssues`、`CreateIssue`、`UpdateIssueStatus`。
- 返回类型用生成的 struct，不手写 row 扫描。
- 动态过滤或聚合这类 sqlc 表达不了的复杂查询，用 `db.QueryContext` 手写，仍然走 pgx。

## 事务边界

- 事务在 service 层开，一个业务用例一个事务；handler 不开事务，store 不自行嵌套。
- 用 `defer tx.Rollback()` 兜底，成功后 `Commit`；提交后再 `Rollback` 返回 `pgx.ErrTxClosed`，可以忽略。
- 事务内用 `q.WithTx(tx)`，不混用 pool 上的查询。
- 多表原子写放同一事务，不靠「先写再补偿」凑。
- 事务内禁 HTTP、RPC 和文件 IO，外部数据先取好再开事务。
- 隔离级别默认 read committed；防丢失更新用乐观锁或 `SELECT ... FOR UPDATE`，并写清理由。

```go
func (s *IssueService) Close(ctx context.Context, id string) error {
    tx, err := s.pool.Begin(ctx)
    if err != nil { return err }
    defer func() { _ = tx.Rollback(ctx) }()

    q := s.q.WithTx(tx)
    if err := q.MarkIssueClosed(ctx, id); err != nil { return err }
    if err := q.InsertActivity(ctx, ...); err != nil { return err }
    return tx.Commit(ctx)
}
```

## 连接池

- 池大小按部署定，`MaxConns` 乘副本数不超过数据库连接上限，不要每请求建池。
- 启动时 `pool.Ping(ctx)` 探活，失败就不启动或 readiness 不就绪。
- 进程退出 `pool.Close()`，与优雅停机一起收口。
- 查询用带超时的 `ctx`，不靠数据库默认 statement timeout 兜底。

## 查询纪律

- 关联数据用 join 或 `WHERE id = ANY($1)` 批量查，不要在循环里单查（N+1）。
- 分页优先游标：`(created_at, id) < ($1, $2) ORDER BY ... LIMIT $3`；offset 分页只用于小数据。
- 批量写用 `CopyFrom` 或多值 `INSERT`，禁循环单插。
- 只取需要的列，宽表不 `SELECT *`；查询条件与排序字段都要有索引。
- 新索引走并发建，见迁移一节。
- sqlc 生成的 NULL 用 `pgtype.*` 或指针；`pgtype` 不泄漏到 API，service 层转成领域类型。

## JSON 与特殊类型

- JSON 列用 `json.RawMessage` 或生成的自定义类型，不要在 SQL 里拼 JSON 字符串。
- 数组与枚举用数据库原生类型或明确编码，禁拿逗号分隔字符串模拟数组。
- 时间统一 `timestamptz` 加 UTC，跨时区业务不用 `timestamp`。
- 金额用 `numeric` 或最小货币单位整数，禁 float 存金额。

## 并发控制

- 乐观锁表带 `version` 列，更新条件写 `WHERE id=$1 AND version=$2`，影响行数为 0 就是冲突，返回 409。
- 软删除用 `deleted_at` 或 `deleted` 标记，所有查询默认过滤；唯一索引要包含删除维度，或用部分索引。
- 防重靠数据库唯一约束，不只靠应用层先查再插；唯一冲突映射 409。
- 幂等写入用 `ON CONFLICT DO NOTHING/UPDATE` 加幂等键，覆盖重试与重复投递。

## SQL 注入与权限

- 禁字符串拼 SQL，一律参数化查询或走 sqlc。
- 动态排序字段用白名单映射，不拼用户输入。
- 应用账号只拿需要的表权限，迁移账号与应用账号分离（项目支持时）。
- 查询必须带 `workspace_id` / `tenant_id` 过滤，过滤值从认证上下文取，不信任请求体。
- 敏感列加密脱敏按项目安全规范；日志不打印 SQL 参数里的敏感值。

## 迁移

- 用「先确认项目形态」确认的项目 runner，不新增第二套。
- 生产迁移以前向为主，down 必须真实可回滚，禁空文件。
- 破坏性变更走 expand-contract：加新列或新表，双写或回填，切读，再删旧。
- 大表禁直接改类型或加 NOT NULL。
- PostgreSQL 大表用 `CREATE INDEX CONCURRENTLY`，单独成文件、不在事务里跑；失败留下的 INVALID 索引，重试前先清理。
- PG 11+ 加列带默认值安全，改默认值与改类型仍要评估锁。
- 改迁移后跑项目迁移测试，例如 `go test ./cmd/migrate ./internal/migrations`。
- 新迁移编号取当前最大加一。

写数据层或改迁移时读 [sqlc-pgx.md](references/sqlc-pgx.md) 的模板和 [migrations.md](references/migrations.md) 的检查表。

## 产出前自查

- [ ] 查询走 sqlc 或参数化，没有字符串拼 SQL。
- [ ] 事务在 service 层，`defer Rollback` 完整，事务内没有外部 IO。
- [ ] `rows`、`tx`、`pool` 正确关闭，`rows.Err()` 有检查。
- [ ] 列表批量取关联数据，没有循环单查。
- [ ] 分页有上限，排序字段走白名单。
- [ ] 工作区或租户过滤从认证上下文取。
- [ ] 迁移可回滚，大表索引用并发建，破坏性变更走 expand-contract。
- [ ] 生成代码零漂移。
