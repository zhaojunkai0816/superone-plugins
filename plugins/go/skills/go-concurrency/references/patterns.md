# 并发模式补充

> 设计并发结构、排查泄漏或选择同步原语时读。

## 单飞（singleflight）

同一 key 的并发请求只执行一次，其余等结果：

```go
var g singleflight.Group

func (s *Service) load(ctx context.Context, id string) (*Item, error) {
    v, err, _ := g.Do(id, func() (any, error) {
        return s.repo.Get(ctx, id)
    })
    if err != nil {
        return nil, err
    }
    return v.(*Item), nil
}
```

注意：`Do` 不感知调用方 ctx，慢请求会拖住同 key 的其他调用方。需要取消语义时用带 ctx 的变体或自己实现。

## 限流

- 令牌桶：`golang.org/x/time/rate`，适合单机平滑限流。
- 信号量：带缓冲 channel 控制并发数（`sem <- struct{}{}`、`<-sem`）。
- 分布式限流：Redis + Lua 或项目既有网关，不要在多副本下用本地桶假装全局。

## 并发安全缓存

```go
type cache struct {
    mu sync.RWMutex
    m  map[string]entry
}

func (c *cache) Get(k string) (entry, bool) {
    c.mu.RLock()
    defer c.mu.RUnlock()
    v, ok := c.m[k]
    return v, ok
}
```

- 读多写少用 `RWMutex`，写多用普通 `Mutex` 或分片。
- 带过期时间时用 `sync.Map` 不一定更好，先按访问模式选。
- 缓存击穿用 singleflight，雪崩用随机 TTL。

## 原子计数

```go
var n atomic.Int64
n.Add(1)
v := n.Load()
```

- 简单计数用 `atomic`，复合状态用 mutex。
- `atomic.Value` 只放不可变快照，不要放会被原地修改的 struct。

## 并发安全的初始化

```go
var (
    once   sync.Once
    client *http.Client
)

func getClient() *http.Client {
    once.Do(func() {
        client = &http.Client{Timeout: 10 * time.Second}
    })
    return client
}
```

- 优先在 `main` 显式初始化并注入，`sync.Once` 只用于确实无法注入的库级单例。
- `init()` 有副作用会让测试不可控，避免。

## 排查 goroutine 泄漏

```go
pprof.Lookup("goroutine").WriteTo(os.Stderr, 1) // 1 = 带栈
```

或 `go tool pprof http://localhost:6060/debug/pprof/goroutine?debug=1`。

- 看长期存活且数量增长的栈：常见于 ticker、订阅、未关闭的连接、阻塞的 channel 发送。
- 测试里可用 `runtime.NumGoroutine()` 前后对比，但只作辅助，栈更可靠。

## 常见反模式

| 反模式 | 后果 | 替换 |
| --- | --- | --- |
| `go func(){...}()` 不等待 | 泄漏、测试不稳定 | errgroup / WaitGroup |
| `for { select {} }` 无 ctx | 无法退出 | 加 `ctx.Done()` |
| 无缓冲 channel 双向等待 | 死锁 | 明确缓冲与关闭责任 |
| 用 `time.Sleep` 等 goroutine | flaky | 用 channel / WaitGroup 同步 |
| 关闭接收方 channel | panic | 只由发送方关闭 |
| 锁内做 IO | 吞吐塌陷 | 缩小临界区 |
| 复制含 mutex 的 struct | 锁失效 | 用指针 |
| `sync.Map` 当万能 map | 性能更差 | 按读写模式选 |
