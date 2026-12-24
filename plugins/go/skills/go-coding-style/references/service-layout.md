# Go 服务 / CLI / worker 目录落位

> 本文件只在新建服务、调整目录或判断「这段代码该放哪」时读。项目已有约定时以项目为准。

## HTTP / gRPC 服务

```text
server/
├── cmd/
│   ├── server/main.go          # 装配：config → logger → db → router → serve；只做接线
│   └── migrate/main.go         # 迁移 runner（项目已有则跟随）
├── internal/
│   ├── config/                 # 环境变量/配置解析与校验
│   ├── handler/                # HTTP handler 或 gRPC server：解析请求、调 service、写响应
│   ├── service/                # 业务规则、事务边界、领域编排
│   ├── store/ 或 repo/         # 数据访问：sqlc 查询、pgx、缓存
│   ├── middleware/             # 认证、请求日志、限流、CORS、恢复
│   ├── events/                 # 事件契约与发布/订阅
│   └── testutil/               # 测试 fixture 与断言辅助（仅测试引用）
├── pkg/                        # 真正对外复用、可被其他 module 导入的包
├── migrations/                 # SQL 迁移（runner 由项目定）
├── sqlc.yaml
└── go.mod
```

职责边界：

- `cmd/` 只做装配与生命周期，不写业务分支。
- `handler` 不直接碰 SQL，`service` 不直接读写 `http.ResponseWriter`。
- `store` 返回领域可用的类型或 sqlc 生成类型，不把 `pgx.Rows` 泄漏到上层。
- `pkg/` 不是杂物间：只有确实被外部导入才放；否则留在 `internal/`。

## CLI

```text
cmd/<cli>/main.go        # 只调 cli.Execute()
internal/cli/            # 命令树、参数绑定、输出
internal/<domain>/       # 命令复用的业务逻辑
```

- 命令按动词分组：`<cli> issue list`、`<cli> issue create`，全局 flag（config、verbose、output）挂根命令。
- `main()` 只做 `os.Exit(cli.Execute())`，业务错误在命令层转退出码，不 panic。
- 输出默认人类可读，`--json` 给机器，不把日志混进 stdout（日志走 stderr）。

## worker / daemon

```text
cmd/<worker>/main.go     # 解析配置 → 建依赖 → run(ctx) → 优雅退出
internal/<domain>/       # 任务处理逻辑
internal/queue/          # 队列/outbox 适配
internal/scheduler/      # cron/周期任务
```

- `run(ctx) error` 是唯一入口：用一个根 context 串起所有 goroutine。
- 后台任务与 HTTP 服务分进程时，各自有独立 `cmd/`，同进程时用 `errgroup` 统一退出。
- 一次性 backfill 命令单独 `cmd/<backfill>/`：可重入、可 dry-run、有进度与退出码。

## 反例

- `internal/common/`、`utils/`、`helpers/` 全家桶：职责不清，最后什么都能往里塞。
- service 返回 `*http.Request` 或 `http.ResponseWriter`：业务与传输层耦合。
- 所有接口都放 `internal/contract/`：接口应由消费方就近声明。
