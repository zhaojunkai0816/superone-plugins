# python

Python 服务端（FastAPI）编码规范 skill 集：覆盖编码方法论、接口、数据访问、异步、测试、可观测与性能取证。

## 安装

```bash
claude plugin install python@superone-plugins --scope project
```

## skill

| skill | 管什么 |
| --- | --- |
| `python-coding-style` | 编码方法论、FastAPI 分层落位、分批编码与每批 Gate、陷阱清单 |
| `python-api-design` | 接口契约、pydantic v2 模型、错误结构与分页/幂等/版本 |
| `python-data-access` | SQLAlchemy 2.0、事务边界、N+1、迁移纪律 |
| `python-async-runtime` | 异步正确性、超时、并发与优雅关闭 |
| `python-testing` | fixture 分层、TestClient、DB 回滚、负向用例 |
| `python-observability` | 结构化日志、trace_id、指标与脱敏 |
| `python-performance-profiling` | cProfile / py-spy / tracemalloc 等性能取证 |

技术基线：Python 3.13 · uv · ruff · mypy strict · FastAPI · SQLAlchemy 2.0 + Alembic · pytest。
