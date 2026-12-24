# FastAPI 项目落位口径

适用于 FastAPI / Litestar / Starlette 同构项目。先 Grep 项目现状（`pyproject.toml`、`src/` 或 `app/` 目录、既有 router 组织），本项目已有结构优先，以下是新代码的默认落位与边界。

## 目录骨架

```text
src/app/
├── main.py              # create_app / lifespan / middleware 装配
├── config.py            # pydantic-settings 配置模型（唯一配置入口）
├── api/
│   ├── deps.py          # 共享依赖（get_session / 当前用户 / 分页参数）
│   └── v1/
│       └── users.py     # APIRouter：路由 + 请求/响应模型绑定
├── service/
│   └── user_service.py  # 业务规则、事务编排
├── repository/
│   └── user_repository.py  # SQL/ORM 访问
├── models/
│   ├── db.py            # SQLAlchemy ORM 模型
│   └── schemas.py       # pydantic 请求/响应模型
├── core/
│   ├── errors.py        # 业务异常 + 错误码
│   └── logging.py       # 日志配置
└── clients/             # 外部 HTTP / 缓存 / 消息客户端适配器
```

## 各层职责与红线

| 层 | 只做 | 禁止 |
| --- | --- | --- |
| `api/` | 解析请求、调 service、返回响应模型、异常转 HTTP | 写业务规则、直接查库、拼 SQL |
| `service/` | 业务规则、事务边界、编排多个 repository/client | 依赖 `Request`/`Response`/`HTTPException` |
| `repository/` | 查询构造、ORM 操作、返回领域对象/模型 | 承载业务判断、跨聚合事务 |
| `models/` | 数据结构定义 | 放业务逻辑 |
| `clients/` | 外部系统适配，超时/重试/错误映射 | 泄漏第三方返回结构到 service |

## 路由纪律

- 一个业务域一个 router 文件，`APIRouter(prefix="/users", tags=["users"])`，在 `api/v1/__init__.py` 汇总挂载。
- 每个端点必须声明 `response_model`（或返回类型注解），否则 OpenAPI 里响应是 `any`，契约失效。
- 路径参数/查询参数用 FastAPI 类型标注（`Annotated[int, Path(gt=0)]`），不手写解析。
- 状态码显式：创建 `201`、删除 `204`、业务失败用统一错误结构（加载 `python:python-api-design` 看错误结构与状态码划分）。
- 路由函数保持薄：解析 → 调 service → 返回，超过 15 行考虑下沉。

## 依赖注入

- 共享依赖放 `api/deps.py`：`get_session`（每请求一个 session）、`get_current_user`、`PaginationParams`。
- 用 `Annotated[T, Depends(...)]` 写法，不在默认参数里堆 `Depends`。
- 依赖只做「取资源 / 校验身份」，不写业务规则。
- 依赖的清理用生成器 + `yield`，`finally` 里关闭资源。

```python
async def get_session() -> AsyncIterator[AsyncSession]:
    async with session_factory() as session:
        yield session
```

## 生命周期与装配

- 用 `lifespan`（`@asynccontextmanager`）管理连接池、HTTP 客户端、缓存客户端，不在 import 时建连接（测试/多 worker 会炸）。
- 中间件只做横切：trace_id、访问日志、异常兜底、CORS，业务逻辑不进中间件。
- 全局异常处理器集中注册，不让每个端点各写一遍兜底。

## 配置

- `config.py` 用 `pydantic-settings` 的 `BaseSettings`，字段带类型与默认值，启动即校验，缺项/类型错直接失败。
- 环境变量前缀统一（如 `APP_`），`.env` 只用于本地，生产走环境变量/密钥管理。
- 禁止在业务代码里散读 `os.environ`，需要配置时从 `Settings` 注入。
- 密钥字段用 `SecretStr`，日志/序列化不泄漏。

## 常见落位错误

- 把 SQL 写在 router 里（应为 repository）。
- service 里 `raise HTTPException`（service 不应知道 HTTP，应抛业务异常由 api 层映射）。
- 响应直接返回 ORM 对象（未配置 `from_attributes` 或泄漏敏感字段）。
- 每个文件各自 `create_engine`（连接池爆炸，应在应用装配处建一次）。
- 在 `main.py` 里写业务路由（应拆 router 文件）。
