# Go 迁移纪律检查表

> 改表结构、加索引、写迁移文件、评审迁移时读。数据库设计理论归 `db:db-design-migration`。

## 前置

- [ ] 已确认项目迁移 runner（`cmd/migrate` / goose / golang-migrate / atlas），不新增第二套。
- [ ] 新迁移编号 = 当前最大编号 + 1；不跳号、不复用。
- [ ] 已 rebase 到最新主分支，避免编号冲突。
- [ ] 迁移文件命名与项目一致（`NNN_slug.up.sql` / `.down.sql`）。
- [ ] 本地跑过 up → down → up，确认可逆。

## 安全 DDL

| 操作 | 风险 | 做法 |
| --- | --- | --- |
| 加可空列 | 低 | 直接加，应用兼容 null |
| 加非空列 | 高 | 先加可空 + 默认 + 回填 → 再设 NOT NULL |
| 改列类型 | 高 | 新列 + 双写 + 回填 + 切读 + 删旧（expand-contract） |
| 加索引 | 中 | 大表 `CREATE INDEX CONCURRENTLY`，单独文件、不在事务 |
| 删列/删表 | 高 | 先停写/停读，确认无代码引用，再删 |
| 加外键 | 中/高 | 评估锁与写入放大；项目若禁 FK 则应用层校验 |
| 改默认值 | 低/中 | PG 11+ 常量默认值安全；表达式默认值评估重写 |

## 并发索引

```sql
-- 00123_issue_status_idx.up.sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_issue_status
ON issue (workspace_id, status)
WHERE deleted_at IS NULL;
```

- 单独成文件，runner 对该文件不开显式事务。
- 失败留下 `INVALID` 索引，重试前先 `DROP INDEX IF EXISTS`，或由 runner 清理表处理。
- 项目有 `concurrentIndexCleanups` 之类登记表时，按项目规则登记 up/down 两个方向。
- `IF NOT EXISTS` 只防重复建不防 INVALID，清理逻辑仍要写。

## expand-contract（零停机）

1. Expand：加新列/新表/新索引，旧代码不受影响。
2. 双写：应用同时写新旧结构，新结构可空。
3. 回填：后台分批回填，可暂停、可重入、有进度。
4. 切读：读路径切到新结构，观察指标。
5. Contract：确认无旧读写后，删旧列/旧表/旧索引。

- 每一步独立发布，不把 1–5 塞进一个迁移。
- 回填用批处理 + 限流，避免长事务与复制延迟。
- 回滚方案写在迁移 PR 描述里，不靠「应该能回」。

## 数据迁移

- 幂等：重复执行不产生重复数据（`ON CONFLICT`、`WHERE NOT EXISTS`）。
- 分批：大表按主键/时间分页处理，单批有上限与 sleep。
- 可观测：记录已处理行数、失败行、耗时，失败可续跑。
- 校验：迁移后对账（行数、关键聚合、抽样），不只信 exit code。
- 备份/快照：破坏性变更前确认有可恢复点（项目流程要求时）。

## 迁移测试

```bash
# 项目有迁移测试时
go test ./cmd/migrate ./internal/migrations

# 本地空库回放
createdb test_migrate
go run ./cmd/migrate up
go run ./cmd/migrate down
go run ./cmd/migrate up
```

- CI 在空库上跑全量迁移，确认从零可建。
- 有 `down` 的项目跑一次 down/up 往返验证可逆。
- down 是空文件视为不可逆，需在 PR 说明。
- 迁移涉及条件 DDL 时，后续 DDL 要幂等（`IF EXISTS` / `IF NOT EXISTS`）。
