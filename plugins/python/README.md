# python 插件

Python 服务端（FastAPI）编码规范 skill 集。跨项目通用、自包含（规则真相源在本插件 reference，不读项目本地 rules）。覆盖「怎么写代码」与「怎么保证代码质量」。

> **每批性能影响评估（硬约束）**：`python-coding-style` 的「性能影响评估」节——每批三问必做并留结论，判定为「有」按面加载 `python-data-access`（N+1/分页/eager loading）或 `python-async-runtime`（同步阻塞/并发）。量化验证：Python profiling / 内存取证查本插件 `python-performance-profiling`。

## 组成

| Skill | 管什么 |
| --- | --- |
| [python-coding-style](skills/python-coding-style/SKILL.md) | 编码方法论：类型优先、边界模型化、FastAPI 分层落位（api/service/repository/models/clients）、分批编码 + 每批 Gate、Python 陷阱清单 |
| [python-api-design](skills/python-api-design/SKILL.md) | 接口契约：pydantic v2 请求/响应/查询模型分离、字段校验、统一错误结构与错误码、分页/幂等/版本、OpenAPI 注解即契约 |
| [python-data-access](skills/python-data-access/SKILL.md) | SQLAlchemy 2.0 typed 模型、session/事务边界、N+1 与 eager loading、分页、审计/软删除/乐观锁、防注入、Alembic 迁移纪律 |
| [python-async-runtime](skills/python-async-runtime/SKILL.md) | 异步正确性：async 里禁同步阻塞、外部调用强制 timeout、TaskGroup/gather、取消与优雅关闭、后台任务边界、GIL、分布式锁与幂等 |
| [python-testing](skills/python-testing/SKILL.md) | 测试写法：fixture 分层、TestClient/httpx、dependency_overrides、DB 每例事务回滚、respx/polyfactory/time-machine、负向用例、契约测试 |
| [python-observability](skills/python-observability/SKILL.md) | 可观测：logging/structlog 门面、JSON 结构化、trace_id contextvars + 中间件、访问/错误日志、PII 脱敏、Prometheus 指标 |
| [python-performance-profiling](skills/python-performance-profiling/SKILL.md) | 性能量化取证：cProfile/pyinstrument 函数耗时、py-spy 在线采样与火焰图、tracemalloc 内存增长、asyncio 慢回调与事件循环阻塞、SQLAlchemy 查询次数与 N+1 证据 |

## references

- `python-coding-style/references/`：FastAPI 目录落位口径、Python 后端陷阱完整清单（30+ 条，P0/P1/P2 分级）。
- `python-api-design/references/templates.md`：请求/响应/分页模型、业务异常、统一错误响应、全局异常处理器、路由示例。
- `python-data-access/references/`：SQLAlchemy 2.0 typed 模型/session/repository/service 模板、Alembic 工作流与迁移评审清单。

## 技术基线

Python 3.13 · uv · ruff · mypy strict · FastAPI · pydantic v2 + pydantic-settings · SQLAlchemy 2.0 + Alembic · asyncpg/psycopg 3 · httpx · pytest。**工具链强制 uv + ruff + pytest**（禁新项目 poetry/pip/black/isort/flake8，存量必须迁移）；工具链配置标准（pyproject 模板、依赖准入、存量迁移）按项目工程标准落骨架与对账。

## 为什么没有 lint hook

机械规则由 ruff 规则族（`E/F/B/S/ASYNC/BLE/DTZ/T20/G/TRY/PERF/D…`）在写码与 CI 时拦截，比 grep hook 准且可自动修；本插件不重复造一层模式匹配兜底。语义类规范（边界模型、事务边界、异步阻塞、N+1）靠 skill 对照。
