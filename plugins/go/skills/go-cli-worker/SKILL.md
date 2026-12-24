---
name: go-cli-worker
description: "Go CLI 与后台 worker / daemon 编写规范。当用户要「写 Go CLI、cobra 怎么用、Go daemon、Go worker、后台任务、cron 定时任务、优雅退出、重试退避、单实例锁、backfill 命令」或提到 Go CLI / 后台服务时使用。"
user-invocable: false
paths:
  - "**/cmd/**"
  - "**/internal/cli/**"
  - "**/internal/daemon/**"
  - "**/internal/worker/**"
---

# Go CLI 与后台 worker / daemon

先分流两类任务：一次性命令原型（跑完即退）走「CLI 结构」到「信号与生命周期」、「backfill / 一次性命令」；常驻 worker / daemon / cron（长跑）走「worker / daemon」到「cron / 周期任务」。「配置优先级」和「信号与生命周期」两族通用，两族生命周期不同，各走各的章节，不合成一段通用清单。

## CLI 结构

- 需要子命令与 flag 分组用 `spf13/cobra` 加 `pflag`，简单工具用标准库 `flag`；一个 CLI 不混用两套参数库。
- `main` 极薄，只做 `os.Exit(cli.Execute())`，业务与参数解析放 `internal/cli`。
- 命令树按动词组织：`<cli> issue list`、`<cli> issue create`；全局 flag（`--config`、`--verbose`、`--json`）挂根命令。
- 命令用 `RunE` 返回 error，由根命令统一转退出码并打印，不在每个命令里 `os.Exit`。
- 结果写 stdout（支持 `--json`），日志写 stderr，这样脚本可以安全管道 stdout。

搭新 CLI 或重构命令树时读 [cli-template.md](references/cli-template.md) 的目录与 main、root、子命令、配置合并、输出模板；只改单个子命令不预载。

## 配置优先级

优先级从高到低：命令行 flag、环境变量、配置文件、默认值。

- 用 `viper` 或自己写 `config.Load(flags, env)`，所有来源在一处合并，命令层只读最终结构。
- 配置文件路径可以用 `--config` 覆盖，默认路径按项目约定（`~/.config/<app>/config.yaml` 或仓库内）。
- 凭据不落配置文件，token、密码走环境变量或系统密钥链，仓库内只放占位符。
- 配置加载失败要给出可操作的错误（哪个文件、哪一行），不 panic。

## 退出码

| 码 | 含义 |
| --- | --- |
| `0` | 成功 |
| `1` | 一般失败 |
| `2` | 用法错误（参数/子命令错） |
| `130` | SIGINT 中断 |
| `143` | SIGTERM 终止 |

- 业务可区分的失败用文档化的码（如 3 未找到、4 冲突），新码写进 README，不随意扩张；项目另有约定时从项目约定。
- 错误信息写 stderr，一次说清「什么失败 + 下一步」，不打印 stack（除非 `--debug`）。

## 信号与生命周期

```go
func Execute() int {
    ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
    defer stop()

    if err := rootCmd.ExecuteContext(ctx); err != nil {
        fmt.Fprintln(os.Stderr, err)
        return 1
    }
    return 0
}
```

- 所有命令接受 `ctx`，长任务在 `ctx.Done()` 时停止。
- 第二次信号强制退出：第一次优雅收尾，第二次直接 `os.Exit`。
- 子进程（daemon 拉起、执行外部命令）在退出时终止并等待，不留孤儿。

## worker / daemon

- 入口是 `run(ctx) error`：解析配置、建依赖、启动子任务、等 ctx、收尾。
- 生命周期显式：`Init → Start → Wait → Stop`，每个阶段的错误可区分。
- 单实例锁：daemon 类进程用文件锁、PID 文件或数据库 advisory lock 防重复启动，锁要能处理陈旧 PID。
- 后台进程 stderr 可能被丢弃，日志用 `lumberjack` 这类轮转或交给 supervisor 收集；前台模式仍写 stderr。
- 健康自检：daemon 提供 `status` 子命令或本地 socket 探活，状态文件写 PID、启动时间与版本。
- 退出清理：连接、临时文件、子进程、锁文件在 `defer` 或 Stop 中释放。

写 worker / daemon、消息消费、cron 或 backfill 时读 [worker-patterns.md](references/worker-patterns.md) 的入口、消费循环、退避、outbox、锁、cron、backfill 模板；只改单个处理函数不预载。

## 重试与退避

- 只重试可重试错误：网络超时、429、5xx、死锁或序列化冲突；参数错误、404、权限错误不重试。
- 指数退避加抖动：`base * 2^n` 加 random jitter，设最大次数与最大间隔。
- 尊重 `ctx`：用 `select` 等退避或 ctx 取消，取消时立即返回。
- 重试预算整体设 deadline，避免无限重试拖住队列。
- 用 `cenkalti/backoff` 或统一封装，不在每个调用点手写循环。

## 幂等与 at-least-once

- 消息与任务按至少一次投递设计，处理逻辑必须幂等，用业务唯一键或去重表。
- outbox：业务写库与发消息在同一事务里写 outbox 表，后台轮询发布，避免「写库成功、发消息失败」。
- 消费确认：处理成功后再 ack，失败按策略重试或进死信，不静默丢。
- 死信队列：超过重试上限进 DLQ，保留原消息与错误原因，人工可重放。
- 重复执行安全：`INSERT ... ON CONFLICT DO NOTHING`、状态机幂等转移、外部调用幂等键。

## cron / 周期任务

- 用 `robfig/cron` 或项目调度器。
- 时区显式（UTC 或项目约定），不依赖机器本地时区。
- 任务间避免重叠：上一次没结束就跳过或排队，按业务语义定。
- 分布式部署用数据库锁或 leader election，保证同一时刻只有一个实例执行。
- 记录每次执行的开始、结束、耗时与结果，失败告警不静默。

## backfill / 一次性命令

- 单独 `cmd/<backfill>/`，带 `--dry-run`、`--from`、`--to`、`--batch-size`、`--limit`。
- 可重入：中断后重跑不重复处理，用游标或水位记录进度。
- 限流：批间 sleep、并发上限，避免拖垮数据库。
- 进度与对账：日志输出已处理、剩余、失败，结束时给汇总并可抽样校验。
- 不把 backfill 逻辑塞进常驻 worker 的启动路径。
