# worker / daemon / 重试 / outbox 模板

> 写后台 worker、daemon、消息消费、定时任务或 backfill 时读。

## worker 入口

```go
func run(ctx context.Context, cfg Config, log *slog.Logger) error {
    pool, err := newPool(ctx, cfg.DSN)
    if err != nil {
        return fmt.Errorf("connect db: %w", err)
    }
    defer pool.Close()

    q := db.New(pool)
    w := worker.New(q, log)

    g, ctx := errgroup.WithContext(ctx)
    g.Go(func() error { return w.Consume(ctx) })
    g.Go(func() error { return w.Sweep(ctx) })

    if err := g.Wait(); err != nil && !errors.Is(err, context.Canceled) {
        return err
    }
    return nil
}
```

## 消费循环

```go
func (w *Worker) Consume(ctx context.Context) error {
    for {
        select {
        case <-ctx.Done():
            return ctx.Err()
        default:
        }

        job, err := w.queue.Dequeue(ctx)
        if err != nil {
            if errors.Is(err, queue.ErrEmpty) {
                if err := sleepCtx(ctx, 500*time.Millisecond); err != nil {
                    return err
                }
                continue
            }
            return fmt.Errorf("dequeue: %w", err)
        }

        if err := w.safeHandle(ctx, job); err != nil {
            w.log.ErrorContext(ctx, "job failed", "job_id", job.ID, "err", err)
            if err := w.queue.Retry(ctx, job, nextBackoff(job.Attempts)); err != nil {
                return fmt.Errorf("retry job %s: %w", job.ID, err)
            }
            continue
        }
        if err := w.queue.Ack(ctx, job); err != nil {
            return fmt.Errorf("ack job %s: %w", job.ID, err)
        }
    }
}
```

## 重试退避

```go
func nextBackoff(attempt int) time.Duration {
    base := 2 * time.Second
    max := 5 * time.Minute
    d := base << min(attempt, 10) // 上限保护
    if d > max {
        d = max
    }
    jitter := time.Duration(rand.Int63n(int64(d / 2)))
    return d/2 + jitter
}

func sleepCtx(ctx context.Context, d time.Duration) error {
    t := time.NewTimer(d)
    defer t.Stop()
    select {
    case <-ctx.Done():
        return ctx.Err()
    case <-t.C:
        return nil
    }
}
```

只重试可重试错误，参数、权限、404 类直接进死信或标失败。

## outbox

```sql
-- 与业务写在同一事务
INSERT INTO outbox (id, topic, payload, created_at)
VALUES ($1, $2, $3, now());
```

发布循环：

```go
func (p *Publisher) Run(ctx context.Context) error {
    for {
        select {
        case <-ctx.Done():
            return ctx.Err()
        default:
        }

        rows, err := p.q.ClaimOutbox(ctx, 100)
        if err != nil {
            return fmt.Errorf("claim outbox: %w", err)
        }
        for _, row := range rows {
            if err := p.publish(ctx, row); err != nil {
                p.log.WarnContext(ctx, "publish failed", "outbox_id", row.ID, "err", err)
                continue // 下一轮重试；超过次数进 DLQ
            }
            if err := p.q.MarkOutboxSent(ctx, row.ID); err != nil {
                return fmt.Errorf("mark outbox: %w", err)
            }
        }
        if len(rows) == 0 {
            if err := sleepCtx(ctx, time.Second); err != nil {
                return err
            }
        }
    }
}
```

`ClaimOutbox` 用 `FOR UPDATE SKIP LOCKED` 支持多实例。

## 单实例锁

```go
func acquireLock(path string) (*os.File, error) {
    f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
    if err != nil {
        return nil, err
    }
    if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
        f.Close()
        return nil, fmt.Errorf("another instance holds %s: %w", path, err)
    }
    return f, nil
}
```

- Unix 用 `flock`，Windows 走项目既有方案（命名互斥量）。
- 状态文件写 PID、版本、启动时间。
- `status` 命令读状态文件，PID 不存在时标 stale。
- 退出时释放锁并删状态文件，崩溃残留由下次启动检测。

## cron

```go
c := cron.New(cron.WithLocation(time.UTC))
_, _ = c.AddFunc("0 */5 * * * *", func() { // 每 5 分钟
    ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
    defer cancel()
    if err := job.Run(ctx); err != nil {
        log.ErrorContext(ctx, "cron job failed", "job", "cleanup", "err", err)
    }
})
c.Start()
defer c.Stop()
```

- 时区显式，表达式写注释。
- 任务可能超过间隔时用 `cron.WithChain(cron.SkipIfStillRunning(...))` 或自己加锁。
- 多副本用数据库 leader lock，只让一个实例执行。

## backfill 命令

```go
var (
    dryRun    bool
    batchSize int
    fromID    string
)

cmd := &cobra.Command{
    Use:   "backfill-issue-activity",
    Short: "backfill activity rows",
    RunE: func(cmd *cobra.Command, _ []string) error {
        return runBackfill(cmd.Context(), backfillOptions{
            DryRun: dryRun, BatchSize: batchSize, FromID: fromID,
        })
    },
}
cmd.Flags().BoolVar(&dryRun, "dry-run", false, "print plan without writing")
cmd.Flags().IntVar(&batchSize, "batch-size", 500, "rows per batch")
cmd.Flags().StringVar(&fromID, "from", "", "resume after this id")
```

`runBackfill` 要求：

- 用游标分页，批间 `sleepCtx`。
- 进度日志含已处理、剩余、失败。
- 每批独立提交，失败可续跑。
- 结束输出汇总，抽样对账。
