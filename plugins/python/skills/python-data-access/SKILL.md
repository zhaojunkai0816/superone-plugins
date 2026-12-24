---
name: python-data-access
description: "Python 数据访问规范（FastAPI + SQLAlchemy 2.0 + Alembic）：管 ORM 模型、session 与事务边界、查询性能与迁移纪律。当用户要「SQLAlchemy 模型怎么写、session 管理、事务边界、N+1、eager loading、分页查询、Alembic 迁移、autogenerate、数据库落地、ORM 规范」，或提到 Python 数据访问时使用。"
user-invocable: false
paths:
  - "**/*.py"
---

# python-data-access —— Python 数据访问

FastAPI 服务端统一 SQLAlchemy 2.0 typed + Alembic。数据库设计（选型 / 索引 / 零停机）归 [`db:db-design-migration`](../../../db/skills/db-design-migration/SKILL.md)。

## 模型：typed 优先

- 模型用 2.0 的 `Mapped[]` / `mapped_column()` 声明，不用 1.x `Column` 裸写法。
- 所有模型继承项目统一 `Base`（带 `id` / `created_at` / `updated_at` 的 mixin）。
- 字段约束显式：`nullable`、`default`、`server_default`、长度、唯一约束、索引，不靠数据库默认值兜业务。
- 时间字段统一 `DateTime(timezone=True)`，存 UTC。
- 金额用 `Numeric` / 整数分，不用 `Float`。
- 枚举用 `StrEnum` + `Enum(..., native_enum=False)` 或字符串列 + 约束，避免数据库枚举迁移困难。
- 关联关系显式声明 `lazy` 策略，不依赖默认惰性加载（async 下惰性加载直接报错）。

模板见 [`references/sqlalchemy-templates.md`](references/sqlalchemy-templates.md)，新建模型、装配引擎与 session、落 repository/service 模板时必读，仅改查询逻辑不加载。

## Session 与事务边界

- 每请求一个 session：经 FastAPI 依赖 `get_session` 注入。
- 禁模块级全局 session，多请求共享会串数据。
- 事务边界在 service，一个业务用例一个事务。
- repository 只做操作，不自己 commit。
- 只读查询不显式开事务，autobegin 即可。
- 写操作在 service 用 `async with session.begin()` 或显式 commit / rollback。
- 禁在事务里做外部 HTTP 调用：先外部调用，再短事务落库，失败走补偿。
- 异常 rollback 由 session 上下文保证。
- 禁 repository 吞异常后继续用同一 session。

## 查询：防 N+1 与全表加载

| 问题 | 正确做法 |
| --- | --- |
| 列表接口逐条查关联 | 一对多用 `selectinload`，多对一用 `joinedload` |
| 无界 `select(Model)` 返回全表 | 必须分页（`limit`/`offset` 或 cursor） |
| 循环里逐条 `session.get()` | 一次 `where(Model.id.in_(ids))` 批量取 |
| 只为判断存在性取全字段 | `select(exists().where(...))` |
| 统计用 Python `len(list)` | `select(func.count())` |
| 大字段（JSON/文本）列表页全取 | 只选需要的列（`select(Model.id, Model.name)`） |

- 分页统一封装 `paginate(stmt, page, page_size)`，返回 `items` + `total`。
- 复杂查询先写清 SQL 语义，再用 SQLAlchemy 构造。

## 防注入

- 查询一律参数化：ORM 条件用 `where()`，`text()` 必配 `bindparams()`。
- 禁 f-string、`%`、`+` 拼接用户输入进 SQL，`text()` 内同样适用。
- 动态排序、列名走白名单映射，禁把用户输入直接传给 `order_by`。
- 原生 SQL 只在确实需要时用。

## 审计、软删除、乐观锁

- 审计字段：`created_at` / `updated_at` / `created_by` / `updated_by`，由 mixin 或事件统一维护，不在每个方法手写。
- 软删除统一 `deleted_at`（或 `is_deleted`），查询默认过滤。
- 必须提供显式「含已删除」入口，命名同步显式（如 `get_with_deleted`），不用中性名掩盖绕过默认过滤，否则数据不可恢复。
- 乐观锁用 `version` 字段 + `UPDATE ... WHERE version = :old`，受影响行数为 0 抛冲突异常，高并发更新必须用。
- 唯一约束在数据库层建，不只靠应用层查重（并发下应用层查重必漏）。

## Alembic 迁移纪律

- `--autogenerate` 生成后必读迁移文件，确认无意外删表、删列、改类型，`op.alter_column` 是否安全。
- 迁移文件进 git，与模型改动同一提交，禁只改模型不生成迁移。
- CI 跑 `alembic check`，模型与迁移不一致即失败。
- 生产迁移只前向、可回滚，每个 `upgrade()` 配 `downgrade()`。
- 不可逆操作（删列、改类型）在迁移注释里写明回滚方案。
- 大表加索引用 `CREATE INDEX CONCURRENTLY`（PG），不在事务里锁表。

详细流程与命令见 [`references/alembic-workflow.md`](references/alembic-workflow.md)，生成、评审迁移文件时必读，仅写模型不加载。

## 自查

- [ ] 无字符串拼 SQL，原生 SQL 走 `bindparams`。
- [ ] 软删除有显式「含已删除」入口。
- [ ] 模型改动有迁移文件，`alembic check` 通过。
- [ ] 迁移文件已人工评审，含回滚方案。
