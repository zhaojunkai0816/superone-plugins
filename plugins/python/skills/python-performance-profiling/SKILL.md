---
name: python-performance-profiling
description: "Python/FastAPI 性能量化取证（函数耗时、内存增长、查询次数、事件循环阻塞）。当用户要「Python 性能分析、cProfile、py-spy、火焰图、内存泄漏、tracemalloc、asyncio 慢、事件循环阻塞、N+1 取证、FastAPI 接口慢」时使用。"
user-invocable: false
---

# Python 性能怎么取证

本 skill 管函数 / 协程 / 内存 / 查询次数级的取证。接口负载与容量用 k6（`performance:performance-testing`），编码层纪律用 `python:python-coding-style` 及其数据访问 / 异步 skill。

## 先分流：CPU、等待还是查询多

| 现象 | 先看 | 工具 |
| --- | --- | --- |
| CPU 高、接口慢 | 函数耗时分布 | cProfile / pyinstrument / py-spy |
| CPU 不高但慢 | 等 IO / 等锁 / 事件循环被阻塞 | py-spy、asyncio debug、日志时间戳 |
| 内存持续涨 | 对象增长 | tracemalloc、堆快照 |
| 接口慢但函数都快 | 查询次数多 / N+1 | SQL 日志计数、`echo=True` |
| 周期性卡顿 | 慢回调 / 同步阻塞跑在事件循环 | asyncio slow callback |

## 函数耗时：cProfile / pyinstrument

```bash
# 脚本/命令行入口（Windows 无 python3 常名时用 python/py）
python3 -m cProfile -o profile.out -m app.main
python3 -c "import pstats; pstats.Stats('profile.out').sort_stats('cumulative').print_stats(30)"
```

- `cumulative` 看调用链成本，`tottime` 看自身热点。
- 两者都高才是真热点。
- cProfile 开销较大且对 IO 等待刻画偏弱，只用于离线、单次复现。
- pyinstrument 输出树状调用链，适合 Web 请求看「时间花在哪一层」：

```bash
pyinstrument -m uvicorn app.main:app --port 8000
pyinstrument -r html -o profile.html script.py
```

## 在线采样：py-spy

```bash
# 实时看当前栈（不侵入、不停服务）
py-spy top --pid <pid>

# 采样生成火焰图（30 秒）
py-spy record -o flame.svg --pid <pid> --duration 30
```

- 生产、容器内使用需确认权限，`--nonblocking` 可减少停顿。
- 容器无 ptrace 权限装不上 py-spy 时，降级用 cProfile / pyinstrument 离线复现同一场景。
- 离线取证的结论要注明取证环境与线上的差异。
- 火焰图看平台宽度，不看单个尖峰。
- `py-spy dump --pid <pid>` 连续抓几次，看线程是否卡在同一点。

## 异步与事件循环

```python
import asyncio

loop = asyncio.get_running_loop()
loop.set_debug(True)          # 慢回调告警（默认阈值 0.1s）
loop.slow_callback_duration = 0.05
```

- 慢回调告警 = 有同步代码/CPU 计算跑在事件循环里，对应 `python:python-async-runtime` 的「禁同步阻塞」。
- 关注任务数增长（`asyncio.all_tasks()` 数量）、未消费的异常、`gather` 是否变成串行。
- 同步库（requests、阻塞 ORM、文件 IO）跑在 async 路由里，py-spy 能看到栈停在 socket/read 上，别只看日志。

## 内存：tracemalloc

```python
import tracemalloc

tracemalloc.start(25)          # 保留 25 帧
snapshot = tracemalloc.take_snapshot()
for stat in snapshot.statistics("lineno")[:20]:
    print(stat)
```

- 在「稳定运行一段」与「怀疑泄漏点之后」各取一次快照，按 `compare_to` 看净增长。
- 常见来源：全局缓存无上限、闭包持有大对象、请求上下文未清理、连接/任务未关闭。

## 查询次数与 N+1 取证

```python
# 开发环境打开 SQL 日志
engine = create_async_engine(url, echo=True)

# 或按请求统计执行次数（示意）
from sqlalchemy import event
count = 0
@event.listens_for(engine.sync_engine, "before_cursor_execute")
def _count(conn, cursor, statement, parameters, context, executemany):
    global count
    count += 1
```

- 一次列表请求的执行次数应接近常数。
- 次数随返回条数线性增长就是 N+1。
- 结合 `python:python-data-access` 的 eager loading / 分页改法。
- 单条 SQL 的执行计划与索引 → `db:db-performance-profiling`。

## 判定与产物

- 结论四要素：热点位置（函数/协程/查询）、调用次数、单次耗时、占比，缺一不成立。
- 优化前后用同一输入、同一数据量、同一环境对比，只报「感觉快了」不算。
- 结论交调用方落盘。
- 稳定结论进项目架构/容量文档。
- 端到端负载与基线对比 → `performance:performance-testing` 的 k6 场景。

## 红线

- 禁只看一次 profiling 就下结论，至少覆盖目标场景的一次完整请求。
- 禁在事件循环里用阻塞库做性能修复（那是换了个慢法）。
- 禁线上 py-spy 采样不打招呼、不限时长。
