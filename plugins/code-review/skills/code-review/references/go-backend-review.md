# Go 后端审查信号（服务端 / gRPC / CLI / worker）

> Go diff 的专项审查对照。P0 = 线上故障/数据错/安全，P1 = 维护性/性能/可靠性隐患，P2 = 风格与可读性。每条给「看什么 → 常见形态 → 怎么判」。

## 错误处理（P0）

- **错误被吞**：`result, _ := f()`、`defer resp.Body.Close()` 不查错、`if err != nil { log.Println(err); return nil }`。
  - 判：失败是否被上层感知？有没有返回、记录并继续、或明确说明可忽略？
- **包装断链**：`fmt.Errorf("load: %v", err)`。
  - 判：调用方是否需要用 `errors.Is/As`？需要就必须 `%w`。
- **字符串比较错误**：`err.Error() == "not found"`。
- **业务失败 panic**：handler/worker 里 `panic` 表达 404/冲突。
- **重复日志**：service log 后 return，handler 又 log；同一错误两遍。
- **边界未映射**：handler 直接把内部错误原文返回客户端，泄漏 SQL/路径/下游细节。

## 并发（P0）

- **无主 goroutine**：`go func(){...}()` 没有退出条件、没有 `Wait`。
  - 判：谁让它停？谁等它结束？停止时资源是否释放？
- **数据竞争**：并发写 map、共享 slice 无锁、结构体字段跨 goroutine 读写。
  - 判：`-race` 是否覆盖；锁的粒度与保护范围是否一致。
- **循环变量捕获**（Go < 1.22）：闭包捕获循环变量。
- **无界并发**：`for { go f() }`、`errgroup` 不 `SetLimit`、worker 数来自用户输入。
- **channel 误用**：接收方关闭、无缓冲双向等待、`select` 无 `ctx.Done()`。
- **锁拷贝**：含 `sync.Mutex` 的 struct 按值传递/返回（`go vet` 会报）。
- **锁内做 IO**：临界区包含 DB/HTTP 调用，吞吐塌陷。

## context 与生命周期（P0）

- **context 未传递**：下游用 `context.Background()` 替代调用方 `ctx`。
- **cancel 未调用**：`context.WithTimeout` 后没有 `defer cancel()`。
- **context 存 struct**：`type S struct { ctx context.Context }`。
- **停机不完整**：`http.Server` 无 `Shutdown`、后台任务不响应 `ctx.Done()`、信号未处理、子进程留孤儿。
- **二次信号未处理**：第一次优雅、第二次仍不强制退出。

## 资源与 IO（P0/P1）

- **HTTP body 未关**：`resp, err := client.Do(req)` 后没有 `defer resp.Body.Close()`，或未读掉 body。
- **client/server 无 timeout**：默认 `http.Client` 无超时；`http.Server` 缺 `ReadHeaderTimeout` / `ReadTimeout` / `WriteTimeout` / `IdleTimeout`。
- **`sql.Rows` 未关**：没 `defer rows.Close()`，没查 `rows.Err()`。
- **defer 在循环里**：资源累积到函数结束。
- **事务未回滚**：`Begin` 后错误分支直接 return，没有 `defer tx.Rollback()`。
- **连接池未关**：`pgxpool.Pool` / `sql.DB` 退出时不 `Close()`。
- **ticker/timer 泄漏**：`time.Tick` 不可停止、`NewTicker` 未 `Stop()`。
- **大 body 无上限**：未用 `http.MaxBytesReader`，可被大请求打爆内存。

## 数据与 SQL（P0）

- **SQL 拼接**：`fmt.Sprintf("WHERE id = %s", id)`、动态排序字段直接拼用户输入。
- **事务边界错**：handler 开事务、store 自行嵌套、事务内做 HTTP/文件 IO、长事务。
- **N+1**：循环内单查；列表项关联数据没有批量取。
- **全量查询**：无 `LIMIT`、无分页、`SELECT *` 大表。
- **租户隔离缺失**：查询没带 `workspace_id` / `tenant_id`，或从请求体取而非认证上下文。
- **迁移危险**：大表非并发建索引、破坏性改列、down 为空、迁移与代码不同批。
- **生成代码手改**：sqlc/protobuf 生成目录被直接编辑。

## 接口契约（P1）

- **HTTP**：DTO 直接用 DB 生成类型；错误结构不统一；列表无分页上限；写接口无幂等；未知字段处理未定。
- **gRPC**：已发布字段改编号/改类型；枚举无 0 值；错误不用 `status`/`codes`；内部错误透传；调用无 deadline；流式无退出/背压。
- **版本兼容**：删字段、改语义、改枚举值编号；客户端未知枚举无 fallback。

## 可观测与安全（P1）

- **日志**：`log.Printf` / `fmt.Println` 混用；敏感字段（token、密码、完整手机号）入日志；请求体整段打印；日志无 request id。
- **指标**：标签用原始 URL / 用户 ID / 错误消息，基数爆炸；`/metrics` 暴露公网。
- **认证授权**：认证中间件有但资源级授权缺失（越权）；工作区/租户从请求体取。
- **输入**：文件上传无类型/大小限制；路径可由用户控制；外部 URL 无 SSRF 防护。
- **密钥**：硬编码 token / 连接串；凭据进 tracked 文件。

## CLI / worker（P1）

- **退出码不稳定**：同一失败不同码；错误打 stdout；`os.Exit` 散落在命令层。
- **信号**：长任务不响应 SIGINT/SIGTERM；子进程未终止。
- **重试**：对 4xx/参数错误重试；无退避/抖动/上限；不响应 ctx。
- **幂等**：消费/任务重复执行产生重复数据；无去重键；ack 早于处理完成。
- **outbox / DLQ**：写库成功发消息失败无补偿；超过重试无死信。
- **daemon**：无单实例锁；状态文件不校验 PID；日志未落盘；退出不清理。
- **cron**：时区依赖机器本地；多副本重复执行；上次未结束又起一次。

## 工程卫生（P2）

- **格式**：`gofmt` 未过；import 分组乱。
- **`go vet`**：printf 参数、锁拷贝、不可达代码、struct tag 错。
- **依赖**：`go mod tidy` 有漂移；`replace` 指向本地路径；为小工具引入大依赖。
- **接口**：实现方预铺大接口、返回接口而非具体类型；`utils`/`common` 包。
- **全局状态**：包级可变变量、`init()` 副作用。
- **测试**：只测 happy path；无 `-race`；DB 测试断言全表计数（共享库并行时 flaky）；测试依赖执行顺序。
- **注释**：导出符号无 doc comment；注释复述代码；过程语言（「二轮/拍板」）入代码。
