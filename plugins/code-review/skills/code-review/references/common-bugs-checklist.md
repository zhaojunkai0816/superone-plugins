# 通用缺陷速查

语言无关缺陷 + 各栈高危模式。每条是判别信号，不是教程。命中信号再按证据四要素报告。资源清理代码模式见 [performance-review-guide.md](performance-review-guide.md) 内存节，注入防护见 [security-review-guide.md](security-review-guide.md)。

## 通用

- 循环边界差一：`<=` vs `<`，首末元素特殊处理。
- 整型溢出 / 下溢：金额、数量、时间戳运算。
- check-then-act 非原子，详见 [code-quality-universal.md](code-quality-universal.md) TOCTOU 节。
- 空 catch 吞异常，或泛 `catch` 掩盖具体错误类型。
- 错误不向上传播，脏状态向下游扩散。
- 文件句柄、DB 连接、HTTP 连接未关闭。
- 监听器、定时器、订阅在生命周期结束时未移除。

## TypeScript / JavaScript

- async 调用漏 `await`，Promise 被丢弃，异常静默丢失。
- 迭代中修改集合，边遍历边增删。

## React / React 19

- Hooks 在条件或循环里调用。
- Server Component 用客户端 API（`useState` / `useEffect` / `onClick`）。
- 父组件加 `'use client'` 把整棵子树拖成客户端。
- `useFormStatus` 必须在 `<form>` 的子组件。
- `useOptimistic` 用于支付、删除等关键操作。
- `useActionState` 里调 `setState` 而非返回新 state。
- `use()` 每次渲染接收新 Promise。

## TanStack Query v5

- `queryKey` 缺影响数据的参数。
- mutation 成功后未失效相关 query。
- optimistic update 缺 `onError` 回滚。

## Vue 3

- 解构 `reactive()` 对象丢响应性，用 `toRefs`。
- 给 composable 传 `props.x` 而非 `() => props.x` 或 `toRef`。
- `watch` 异步回调缺 `onCleanup`，产生竞态。
- 可重排列表 `v-for` 用 index 当 `:key`。

## Python

- 裸 `except:` 连 `KeyboardInterrupt` / `SystemExit` 都吞。
- 类属性共享可变状态（`class C: items = []`）。
- 值比较用 `is` 而非 `==`。
- 循环里字符串拼接，用 `"".join()`。

## Rust

- `unsafe` 块没有 `SAFETY:` 注释说明不变量。
- async 上下文里阻塞调用（`std::fs`、`std::thread::sleep`）。
- `std::sync::Mutex` 跨 `.await` 持有。
- Future 被 drop 未 await，工作静默丢失。

## Go

- `defer` 写在循环里，资源累积到函数结束。
- 错误包装用 `%v` 而非 `%w`，`errors.Is` / `errors.As` 失效。
- goroutine 无退出机制，泄漏。
- `map` 并发写直接 fatal。
- `sql.Rows` 未关闭、未检查 `rows.Err()`。
- 事务 `Begin` 后无 `defer tx.Rollback()`。
- `time.Tick` 不可停止，应 `NewTicker` + `Stop`。
- 租户查询没带 `tenant_id`，或从请求体取而非认证上下文。

## Java / Spring Boot

- JPA N+1，缺 `fetch join` 或 `@EntityGraph`。
- `Optional.get()` 不先 `isPresent()`。

## PHP

- 认证、token、支付、状态逻辑用弱比较（`==`、`!=`）。
- 不可信数据进 `unserialize()`。
- 文件上传用客户端文件名，缺 MIME 与大小校验。

## Swift

- 闭包强捕获 `self` 缺 `[weak self]`。
- fire-and-forget `Task {}` 从不取消，泄漏。

## C / C++

- 大小计算的整型溢出。
- 返回的迭代器或引用悬垂。
- 文件内私有函数 / 变量缺 `static`。

## SQL

- `= NULL` 而非 `IS NULL`，查不出行。
- 跨库 collation 差异：MySQL 默认大小写不敏感，Postgres 敏感。
- 时间语义：naive 时间戳、server-local `NOW()`、DST 边界。

## API 语义

- 幂等语义错位：幂等操作用 POST，非幂等操作声称可安全重试。
- 只信客户端校验，服务端不复查。
