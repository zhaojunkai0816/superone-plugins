# Python 后端审查信号（FastAPI / SQLAlchemy）

按 diff 触达面选读，不预防性通读。每条给「扫什么 / 错因 / 怎么判」。

## P0 必须拦截

| 信号 | 扫什么 | 错因 / 判据 |
| --- | --- | --- |
| **async 里同步阻塞** | `async def` 内出现 `requests` / `time.sleep` / 同步 DB session / 大文件同步读写 / CPU 密集直跑 | 单事件循环被一个请求卡死，全 worker 排队；同时看是否用 `anyio.to_thread.run_sync` 包装 |
| **外部调用无 timeout** | `httpx.AsyncClient(` / `requests.` / DB / Redis client 创建处 | 一个慢依赖拖死全服务；timeout 必须显式且分 connect/read |
| **N+1 查询** | repository/service 里循环内 `session.get` / 逐条查询；关系属性访问未 `selectinload` / `joinedload` | 列表接口 QPS 越高越致命；`lazy="raise"` 项目可直接看报错路径 |
| **裸 dict 跨层** | service/repository 签名收 `dict` / 返回 `dict`；接口直接返回 `dict` | 字段名无保证、无校验；边界必须是 pydantic 模型 |
| **事务边界错** | repository 内 `commit`；view 里开事务；事务内发 HTTP；多写操作无原子性 | 事务应在 service，一业务用例一事务；长事务锁表 |
| **SQL 拼接** | f-string / `%` / `+` 拼进 `text()` / `execute()` | 注入面；必须 bindparams 或 ORM 表达式 |
| **迁移未评审** | 模型改动无 `migrations/versions/*` 同提交；迁移有意外 `drop_*`；`downgrade()` 缺失 | 上线不可逆；CI 应有 `alembic check` |
| **敏感信息泄漏** | 日志/响应里出现密码、token、完整手机号/身份证；`print` 请求体 | 脱敏统一做；`SecretStr` 是否真的没被序列化 |

## P1 应修

| 信号 | 扫什么 | 错因 |
| --- | --- | --- |
| **错误结构不统一** | service 抛 `HTTPException` / 返回 `None` 表失败 / 零散 `{"error": ...}` | 错误码不稳定，前端无法分支；应统一 `AppError` + 全局 handler |
| **响应模型缺失** | 路由无 `response_model` / 返回 ORM 对象 | OpenAPI 契约失效、敏感字段可能泄漏 |
| **分页缺失/无上限** | 列表接口无 `limit` / `page_size` 无上限 | 大表全量加载打爆内存 |
| **可空与默认值语义不清** | `X | None` 字段未说明「不传 vs null」 | 前端无法判断；description 应写清 |
| **异常吞掉** | `except Exception: pass` / 裸 `except` | 故障不可见；ruff BLE 应拦 |
| **naive datetime** | `datetime.now()` / `utcnow()` | 时区错乱；ruff DTZ 应拦 |
| **日志 f-string** | `logger.info(f"...")` | 级别关闭仍拼接；日志注入面；ruff G 应拦 |
| **连接/客户端每请求新建** | 请求处理里 `create_async_engine` / `AsyncClient()` | 连接池反复建毁，资源泄漏 |
| **依赖新增未过准入** | `pyproject.toml` 新依赖 | 核对依赖准入：维护状态、license、`py.typed`、async 支持、CVE |
| **测试只测 happy path** | 缺 422/401/403/404/409；外部依赖未打桩 | 边界与失败路径才是缺陷高发区 |

## P2 review 建议

- 函数参数 >5 个，考虑模型聚合。
- 分层被绕过（api 直接 import repository 之外还写 SQL；service import FastAPI 类型）。
- 配置散读 `os.environ`，未走 `Settings`。
- 循环内 `list.append` 可用推导式 / 批量操作替代。
- 覆盖率新增代码下降（`diff-cover`）。

## 快速判定顺序

1. 先看 `git diff --stat` 与改动文件落层（api / service / repository / models / migrations / tests）。
2. 有 `async def` → 先扫阻塞与 timeout。
3. 有列表查询 → 先扫分页与 N+1。
4. 有模型/迁移 → 先扫迁移文件与 `alembic check` 证据。
5. 有接口变更 → 扫请求/响应模型、错误结构、OpenAPI 注解。
6. 有依赖变更 → 过准入清单。
7. 其余按通用维度（安全/性能/正确性/架构/可维护性/测试）扫。
