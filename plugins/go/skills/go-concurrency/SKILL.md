---
name: go-concurrency
description: "Go 并发与生命周期纪律。当用户要「写 Go 并发、goroutine 泄漏、context 取消、errgroup、channel 怎么用、worker pool、Go 竞态、go test -race、Go 优雅停机、Go 信号处理」或提到 Go 并发正确性时使用。"
user-invocable: false
paths:
  - "**/*.go"
---

# Go 并发与生命周期纪律

## 所有权与三条铁律

谁创建 goroutine，谁负责让它退出并等它结束。

1. 每个 goroutine 都要有退出条件：`ctx.Done()`、channel 关闭、任务队列耗尽，至少占一个。
2. 每个 goroutine 都要有等待方式：`errgroup.Wait()`、`sync.WaitGroup.Wait()` 或 `<-done`；起了不等就是泄漏。
3. 并发写共享状态必须同步：mutex、channel、atomic 三选一；map 并发写直接 fatal。

## context

- 入口用 `signal.NotifyContext` 或 `r.Context()` 创建，一路传到 IO 边界。
- `ctx` 作第一个参数传递，不存进 struct。
- 用 `WithTimeout`、`WithCancel` 创建后必须 `defer cancel()`，提前返回也要执行。
- 调用前检查 `ctx.Err()`，不对已取消的 ctx 做重活。
- 只有 `main` 或独立的明确后台任务可以新建 `context.Background()`。

## errgroup

并行子任务遇到首错就取消全部，用 `SetLimit` 把在途 goroutine 数量钉死：

```go
g, ctx := errgroup.WithContext(ctx)
g.SetLimit(8) // 有界并发，防止打爆下游
for _, id := range ids {
    g.Go(func() error { return process(ctx, id) })
}
if err := g.Wait(); err != nil {
    return fmt.Errorf("process batch: %w", err)
}
```

- `SetLimit(n)` 按下游容量给，是在途 goroutine 的硬顶，也是背压第一道闸。
- 子任务必须响应 ctx 取消，不可取消的阻塞调用是设计缺陷。
- 需要收集全部结果而不是首错时，改用 channel 加 WaitGroup，每个结果里带错误。
- 需要单飞、限流、并发安全缓存、原子计数或排查泄漏时读 [patterns.md](references/patterns.md)；只用基础 errgroup 或 worker pool 时不加载。

## channel

- 关闭责任只归发送方。
- 用 `chan<-`、`<-chan` 表达方向。
- 有界缓冲用来削峰；无界缓冲等于把内存当队列，迟早 OOM。
- `select` 永远带 `ctx.Done()` 分支，避免永久阻塞。
- 传指针或 ID，不传大对象。
- 不用 channel 做锁，互斥用 `sync.Mutex`。

## worker pool 与背压

worker 数按下游容量从配置取，不是越多越快；过多并发打爆下游，还加剧调度抖动。生产端在队列满时要阻塞或降级，不能无限入队，否则背压变成内存增长。关闭顺序固定：停生产、关 jobs、等 worker、关 errCh、读 errCh。消费循环的最小团队形：

```go
for {
    select {
    case <-ctx.Done():
        return
    case job, ok := <-jobs:
        if !ok {
            return
        }
        if err := handle(ctx, job); err != nil {
            select {
            case errCh <- err:
            case <-ctx.Done():
                return
            }
        }
    }
}
```

## 定时器与泄漏

- `time.Tick` 不可停止，用 `time.NewTicker` 并 `defer ticker.Stop()`。
- `context.WithTimeout` 不 cancel 会泄漏 timer，记得 `defer cancel()`。
- 每个长生命周期 goroutine 在退出时释放它持有的 ticker、timer、订阅与连接。
- `httptest.Server`、`grpc.Server`、`sql.DB`、`pgxpool.Pool` 在测试与进程退出时关闭。

## 竞态检测

```bash
go test -race ./...
go build -race ./...
```

- 涉及并发的包 Gate 必须带 `-race`，CI 至少跑一次全量 `-race`。
- `-race` 依赖 CGO 竞态运行时；`CGO_ENABLED=0` 或交叉编译的构建要另设一个开 CGO 的 job，否则检测器没编进去，跑出来的「通过」是假阴性。
- 竞态报告是真 bug，不要用 sleep 或重试掩盖。

## 优雅停机

```go
ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
defer stop()

g, ctx := errgroup.WithContext(ctx)
g.Go(func() error { return runHTTP(ctx, srv) })
g.Go(func() error { return runWorker(ctx, w) })

if err := g.Wait(); err != nil && !errors.Is(err, context.Canceled) {
    return err
}
```

- 收到信号后按顺序收：停止接收新请求，等在途请求，停 worker，关连接池，再退出。
- `http.Server.Shutdown` 要给超时，超时后再 `Close`。
- 后台任务把 `ctx.Done()` 当作唯一退出信号，不用全局 flag 轮询。

## 反模式

- 无界 `g.Go`：万级任务瞬间起万级 goroutine，内存与调度一起失控。
- 关闭顺序反了：生产端还在发送就关 jobs，或 worker 还在发送就关 errCh，都会 `send on closed channel` panic 并丢错误。
- 在 `CGO_ENABLED=0` 或交叉编译下跑 `-race`：检测器未编入，跑出来的「通过」是假阴性。
- 关闭接收方 channel：仍在发送的生产者会 panic。
- 锁内做 IO：临界区被 IO 占住，所有竞争者排队，吞吐塌陷；把 IO 移到锁外。
- 复制含 mutex 的 struct：副本各持一把锁，原锁保护不到共享状态；按指针传递。
