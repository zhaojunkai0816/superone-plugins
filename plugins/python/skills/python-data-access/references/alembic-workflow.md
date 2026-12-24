# Alembic 迁移工作流（FastAPI + SQLAlchemy async）

## 一次性初始化

```bash
uv run alembic init -t async migrations
```

生成的 `migrations/env.py` 需按项目改三处：

```python
from app.models.base import Base
from app.config import settings

# 1. 指向项目 Base.metadata
target_metadata = Base.metadata

# 2. 用项目配置的 URL（不要把数据库密码写死在 alembic.ini）
config.set_main_option("sqlalchemy.url", settings.database_url)

# 3. 让类型与 server_default 差异进入比较
context.configure(
    connection=connection,
    target_metadata=target_metadata,
    compare_type=True,
    compare_server_default=True,
)
```

`alembic.ini` 里 `sqlalchemy.url` 留空或占位，真实值从配置读，避免凭据进 git。

## 日常流程

```bash
# 1. 改模型后生成迁移（必须带业务语义的 message）
uv run alembic revision --autogenerate -m "add user status column"

# 2. 必读生成的文件，确认三件事
#    - 没有意外 drop_table / drop_column / 改类型
#    - upgrade 与 downgrade 成对
#    - 大表操作是否需要 CONCURRENTLY
$EDITOR migrations/versions/<new>.py

# 3. 本地空库验证：从零 upgrade 到 head，再 downgrade 一步、再 upgrade
uv run alembic upgrade head
uv run alembic downgrade -1
uv run alembic upgrade head

# 4. CI 检查模型与迁移零漂移
uv run alembic check
```

- 禁只改模型不生成迁移。
- 禁手改已合入主干的迁移文件，新建一个迁移修正。
- 禁迁移里写业务数据逻辑，数据迁移单独一个 revision 并标注清楚。

## 迁移文件评审清单

- [ ] `revision` / `down_revision` 链正确，无分叉（多人同时生成会产生分叉，需 `alembic merge`）。
- [ ] `upgrade()` 与 `downgrade()` 成对，不可逆操作有注释说明回滚方案。
- [ ] 没有意外的 `drop_*`；删除列/表是明确需求且已确认。
- [ ] 改类型/NOT NULL 有存量数据兼容方案（先补默认值、再改）。
- [ ] 大表加索引用 `op.execute("CREATE INDEX CONCURRENTLY ...")`（PG），并注意 CREATE INDEX CONCURRENTLY 不能在事务块里跑，需 `op.get_context().autocommit_block()`。
- [ ] 默认值/约束命名符合项目的 naming convention。
- [ ] 迁移与模型改动在同一个提交。

## 多环境与回滚

- 生产迁移前先备份、确认回滚点。
- 迁移与应用版本一起发布，先迁移后切流量（Expand-Contract 归 `db:db-design-migration`）。
- 回滚优先 `alembic downgrade -1`。
- 不可逆操作走备份恢复或补偿迁移。
- 每个迁移在交付说明里附一行「如何回退」（命令 + 前提）。

## 常见坑

1. `autogenerate` 漏检：`env.py` 没 import 的模型进不了 metadata，用 `models/__init__.py` 汇总导入。
2. async 项目用了同步模板：`env.py` 跑不起来，初始化必须 `alembic init -t async`。
