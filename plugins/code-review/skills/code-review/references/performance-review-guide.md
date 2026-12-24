# 性能审查

先扫信号命中，再对反例定位。阈值表判「多差算问题」。资源生命周期类的信号清单在 [common-bugs-checklist.md](common-bugs-checklist.md) 通用节。

## 阈值速查

| 指标 | 好 | 需改进 | 差 |
| --- | --- | --- | --- |
| LCP（最大内容绘制） | ≤ 2.5s | 2.5-4s | > 4s |
| INP（交互响应） | ≤ 200ms | 200-500ms | > 500ms |
| CLS（布局偏移） | ≤ 0.1 | 0.1-0.25 | > 0.25 |
| JS Bundle | < 200KB | 200-500KB | > 500KB |
| API 响应 | < 100ms | 100-500ms | > 500ms |
| 单条 DB 查询 | < 50ms | 50-200ms | > 200ms |

## 数据库

- N+1：列表查一次，循环体每个关联再查一次，改 eager loading 或批量 IN。
- 索引失效：函数套在列上（`YEAR(created_at)`）或前缀通配符（`LIKE '%x%'`）。
- 复合索引列序要匹配查询条件。
- 大表查询无 `LIMIT`、`SELECT *` 取多余列。
- 拿不准时先 `EXPLAIN` 看执行计划再报。

## API

- 列表接口分页，每页上限封顶。
- 热点数据有缓存，用 Redis 或 `Cache-Control` + `ETag`。
- 响应压缩 gzip / brotli，只返回必要字段。
- 公共端点限流。

## 算法与数据结构

- 循环内线性查找（`includes` / `find` / `indexOf`）改 Set / Map。
- 嵌套循环导致 O(n²)。
- 深递归无界，改迭代。
- 链式 `.map().filter().map()` 改单遍循环。

## 低级效率反模式

- 循环不变量在循环内反复执行，提到循环外。
- 同一函数或查询在单请求内重复调用。
- 独立的 async 操作顺序 `await`，改 `Promise.all` / `asyncio.gather` / `tokio::join!`。
- 模块级或 import 时代码执行重操作（文件 IO、网络、大对象构造）。
- 无界缓存没有 max-size 或 TTL，改有界 LRU。

## 前端

- LCP 元素懒加载是反模式，首屏大图用 `fetchpriority="high"`。
- 媒体无尺寸声明触发 CLS，给 `width/height` 或 `aspect-ratio`。
- 动画 `width` / `height` / `top` / `left` 触发 layout，改 `transform`。
- 列表超过 100 项未虚拟化。
- 整库导入（`lodash`、`moment`）改按需导入。
- 路由级代码分割缺失。
- 字体无 `font-display: swap`。

## 内存泄漏

信号清单见 [common-bugs-checklist.md](common-bugs-checklist.md) 通用·资源生命周期。

- 监听器、定时器、WebSocket 获取后缺对应清理。
- 闭包持有大对象，handler 活多久大对象就活多久。
