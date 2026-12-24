# pprof 取证速查

> 实际做 Go 性能取证时读。

## 采集

| 目标 | 命令 | 说明 |
| --- | --- | --- |
| CPU | `go tool pprof 'http://127.0.0.1:6060/debug/pprof/profile?seconds=30'` | 采样 30s |
| 堆（当前占用） | `go tool pprof 'http://127.0.0.1:6060/debug/pprof/heap'` | 默认 `inuse_space` |
| 堆（累计分配） | `go tool pprof -sample_index=alloc_space ...` | 找分配热点 |
| goroutine | `curl '.../debug/pprof/goroutine?debug=1'` | 按栈聚合 |
| 阻塞 | `go tool pprof '.../debug/pprof/block'` | 需开采样 |
| 锁竞争 | `go tool pprof '.../debug/pprof/mutex'` | 需开采样 |
| 执行 trace | `curl -o trace.out '.../debug/pprof/trace?seconds=5'` | 短窗口 |

离线文件：

```bash
go test -run '^$' -bench BenchmarkX -cpuprofile cpu.out -memprofile mem.out ./pkg/...
go tool pprof -top cpu.out
```

## 采样开关

```go
runtime.SetBlockProfileRate(1)      // 1 = 全采，生产慎用；按需临时开
runtime.SetMutexProfileFraction(5)  // 每 5 次采一次
```

只在排障窗口开，排障结束关掉；长期全采有性能开销。

## 判读命令

```bash
go tool pprof -top -cum profile.out          # 累计
go tool pprof -top profile.out               # flat
go tool pprof -list 'service.ListIssues' profile.out
go tool pprof -peek 'json.Marshal' profile.out
go tool pprof -http=:8080 profile.out        # 图形界面
```

- `-cum` 找调用链上耗时最多的入口。
- `-list` 看函数内哪一行最热。
- `-peek` 看某函数被谁调用、调用了谁。

## heap 判读

```bash
go tool pprof -sample_index=inuse_space heap.out
go tool pprof -sample_index=alloc_space heap.out
go tool pprof -sample_index=inuse_objects heap.out
```

- `inuse_space` 持续增长，泄漏或缓存无界。
- `alloc_space` 高而 `inuse_space` 低，短命对象多，先优化分配。
- `inuse_objects` 看对象数量，定位小对象海量。
- 对比两次 heap：`go tool pprof -base before.out after.out`。

## goroutine 判读

```bash
curl -s 'http://127.0.0.1:6060/debug/pprof/goroutine?debug=2' | head -200
```

- `debug=1` 聚合，`debug=2` 全栈。
- 按栈分组看数量最多的，常见于 `chan receive`、`select`、`IO wait`、`semacquire`。
- 数量随时间增长且栈固定就是泄漏，对照创建点找缺失的退出条件。

## trace 判读

```bash
go tool trace trace.out
```

浏览器打开后看：

- Goroutine analysis：哪些函数创建、阻塞最多。
- Scheduler latency：可运行但没被调度的时长。
- GC：停顿与频率。
- Syscalls / Network：阻塞在系统调用或网络。
- Region：框选时间窗口看该段内的 goroutine 活动。

## 优化验证

1. 改前 benchmark + `-count=6`。
2. 改后同条件 benchmark。
3. `benchstat old.txt new.txt` 看 p 值与中位数变化。
4. 端到端：接口压测（`performance:performance-testing`）或线上指标确认。
5. 记录：目标、改动、函数级收益、端到端收益、回退条件。
