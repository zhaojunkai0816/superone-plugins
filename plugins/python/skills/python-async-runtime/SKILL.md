---
name: python-async-runtime
description: "Python 异步与并发正确性规范（FastAPI/async 服务）：同步阻塞治理、外部调用超时、并发编排与取消、后台任务边界、同步库桥接、GIL 进程模型、分布式锁与幂等。当用户要「async 怎么写、异步阻塞、asyncio、TaskGroup、gather、超时、后台任务、GIL、asyncio 里调同步库、防重复提交」或提到 Python 异步正确性时使用。"
user-invocable: false
paths:
  - "**/*.py"
---

# python-async-runtime —— Python 异步与并发正确性

FastAPI 的 async 路由跑在单一事件循环上，一个同步阻塞调用会卡住整个 worker 的所有请求。

## async 函数里禁同步阻塞

会阻塞线程等待的调用进 `async def` 即红线：网络与 DB 用 async 客户端，文件与同步 SDK 走「同步/异步桥接」，CPU 密集走「GIL 与进程模型」。

判定方法：这段代码会让线程等待吗？会，就不能直接放在 async 路径里。

## 外部调用必须带 timeout

- 每个外部 client 显式 timeout，不同上游按 SLA 分别配，不用一个全局值糊弄。
- 重试用 `tenacity`，带指数退避 + jitter + 最大次数。
- 只对幂等操作重试。
- 复用 client 走连接池，不在请求内反复新建 `AsyncClient`。
- 下游错误映射成项目业务异常，不把 `httpx` 异常透到 API 层。

## 并发编排

- `gather` 默认一个失败不取消其余任务。
- 一个失败整体失败用 `asyncio.TaskGroup`（3.11+），部分成功用 `return_exceptions=True` 并逐条处理。
- Python < 3.11 无 `TaskGroup`：`gather` 收集 task 引用，异常时手动 `cancel()` 其余任务对齐整体取消语义。
- `requires-python` 升到 3.11+ 后换回 `TaskGroup`。
- 并发数要有界：大量任务用 `asyncio.Semaphore` 限流，不要无界 `create_task`。
- 协程间不共享可变状态，共享走 `asyncio.Lock` 或消息传递。
- fire-and-forget 任务无人持有引用可能被 GC 取消，交给 `TaskGroup` 或应用级 `BackgroundTasks`/队列管理。

## 取消与优雅关闭

- 捕获 `asyncio.CancelledError` 后必须重新抛出（清理逻辑除外），吞掉取消会卡死关闭流程。
- 清理逻辑放 `finally`，不放 `except`。
- FastAPI 用 `lifespan` 管理启动/关闭的资源生命周期。
- 关闭时释放连接池与 HTTP client：`await client.aclose()` / `await engine.dispose()`。
- 长任务定期检查取消（`await asyncio.sleep(0)` 让出控制权），不写不可中断的死循环。

## 后台任务边界

| 场景 | 用什么 |
| --- | --- |
| 请求内少量、可丢弃的收尾（发通知、写审计） | FastAPI `BackgroundTasks` |
| 耗时、需重试、需持久化 | 任务队列（arq / celery），不用后台线程或内存队列 |
| 定时任务 | 调度器（APScheduler / 平台定时任务） |

- `BackgroundTasks` 仍在 web 进程里跑，进程重启即丢。
- 重要任务必须进队列。
- 队列任务必须幂等：至少一次投递，可能重复执行。
- 定时任务不在 web 进程里起 sleep 循环。

## 同步/异步桥接

- 同步库没有 async 版：`await anyio.to_thread.run_sync(fn, *args)` 桥接，注意线程池大小。
- 桥接仍顶不住（调用慢且高频）按降级链走：`run_sync` 桥接 → 设线程池上限 → 转任务队列削峰（见「后台任务边界」），不在请求路径硬扛。
- 同步代码调 async 用 `asyncio.run()`，仅限脚本/CLI 入口。
- 已运行的事件循环里再调 `asyncio.run()` 会报 `RuntimeError`。
- 禁 `nest_asyncio` 打补丁，它掩盖架构问题。

## GIL 与进程模型

- GIL 下多线程只对 IO 有效，CPU 密集用 `ProcessPoolExecutor` 或独立 worker/任务队列。
- FastAPI 生产用 `gunicorn -k uvicorn.workers.UvicornWorker -w <N>` 或多个 uvicorn worker。
- `N` 按 CPU 核数与内存定，不是越大越好：每个 worker 独立连接池。
- FastAPI 同步路由（`def`）丢线程池执行：同步阻塞代码写成 `def` 路由比塞进 `async def` 更安全，I/O 密集仍走 async。

## 锁、幂等与防重

- 进程内锁只在单 worker 有效，多 worker/多实例必须分布式锁。
- 分布式锁用 Redis `SET NX PX` + 唯一 token 释放，或 Redisson 等价方案。
- 幂等优先于锁：业务唯一键 + 数据库唯一约束是最终防线，分布式锁只是减少并发。
- 短持有锁（防超卖）要续期 + 唯一 token 释放。
- 长持有锁（防连点）设合理 TTL，两者不能互换。
- 缓存击穿防护用「互斥重建 + 逻辑过期」，不给所有 key 加同一个长锁。

## 自查

- [ ] async 路径无 requests / time.sleep / 同步 DB / 大文件同步 IO / CPU 密集直跑。
- [ ] 每个外部调用有显式 timeout 与有限重试。
- [ ] 并发有界，失败传播方式明确（gather / TaskGroup）。
- [ ] CancelledError 未被吞，lifespan 正确释放资源。
- [ ] 重要后台任务进队列且幂等，未用内存队列冒充。
- [ ] 多实例场景的锁是分布式锁，幂等有数据库唯一约束兜底。
