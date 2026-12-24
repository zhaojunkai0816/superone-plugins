---
name: go-testing
description: "Go 测试写法纪律。当用户要「写 Go 测试、Go 表驱动测试、httptest 测 handler、Go DB 测试、Go fake、golden 文件、go test -race、Go benchmark、Go fuzz、Go 覆盖率」或提到 Go 测试写法时使用。"
user-invocable: false
paths:
  - "**/*_test.go"
---

# Go 测试写法

给定待测函数、handler 或 store，产出 `_test.go` 加覆盖矩阵（成功、失败、边界、错误路径）。

## 测试落点决策树

先判断测什么，再选形态，最后定隔离方式。

| 被测对象 | 形态 | reference |
| --- | --- | --- |
| 纯逻辑（解析 / 计算 / 校验） | 同包表驱动，不碰 IO | 不加载 |
| HTTP handler | `httptest` 直调，只测协议边界 | patterns.md |
| service 依赖 store | `internal/testutil` fake，SQL 语义才用真库 | patterns.md |
| SQL 语义本身 | 真库 + 迁移 fixture | patterns.md |
| 外部服务 / 联调 | integration tag + env，缺失即 skip | patterns.md |

1. 选隔离方式：无共享状态的纯逻辑用例可以加 `t.Parallel`；DB 用例每例隔离，只断言自己的 fixture 行；集成用例用环境变量控制，缺失就 `t.Skip`。
2. 补覆盖矩阵：固定成功、失败、边界、错误路径四类，每类至少一例，用例名写场景不写 `test1`。

## 表驱动（纯逻辑）

- 纯逻辑默认表驱动，一个用例一行，用例名说明场景。
- 失败信息带输入、实际值和期望值，禁只写「assertion failed」。
- `t.Parallel` 只给无共享可变状态的用例。
- 不强制 testify：项目已用就跟随，新项目用标准库。

## HTTP handler

- 需要路由参数时把 Chi 路由 context 注入，不绕过路由层。
- 项目有 `internal/testutil` 断言 helper 时复用，不在每个测试里重写，形态如 `Call(h, req).Want(status).JSON(&out)`。
- 覆盖参数缺失、类型错误、未知字段、越权、下游错误、边界值与分页边界。
- 畸形 JSON 与超大 body 单独测，不只测成功路径。
- 响应断言解码成结构体再比，不比较原始字符串，字段顺序会变。

## 数据层与 DB 测试

- 优先 fake 或内存实现，store 接口的 fake 覆盖大多数 service 测试；只有 SQL 语义本身要真库，例如事务、约束、复杂查询。
- DB 测试复用 `internal/testutil` 的建表、插入与清理 helper。
- 每例隔离有两条路：事务回滚（开始 `Begin`，结束 `Rollback`），或独立数据库与 schema（用项目 `isolated_db` 这类 helper）。
- DB 测试前置项目迁移，保证 schema 与代码一致。
- 不依赖执行顺序，每个测试自己造数据，不靠前例残留状态。
- 需要 testutil、DB fixture、golden 模板，或 benchmark、fuzz、覆盖率模板时，读 [patterns.md](references/patterns.md)；纯逻辑单测不加载该文件。

## fake 与接口

- 接口由消费方定义，service 依赖 `IssueStore` 这类小接口，测试给 fake；不为测试给实现方造大接口。
- fake 放 `internal/testutil` 或测试文件内，只实现用到的方法。
- 不 mock 标准库与第三方库，包一层接口再 fake，比 monkey patch 可靠。
- fake 要能模拟错误路径（返回 sentinel error），不只成功路径。

## 并行安全

- 禁断言全表计数或列表长度，别的包并行跑会干扰，只断言自己的 fixture 行。
- 并行用例不改全局变量，避免测试之间互相干扰。
- 禁固定端口，并行用例会抢同一端口，监听用 `:0` 让系统分配。
- 禁固定文件路径，并行用例会互相覆盖，用 `t.TempDir()`。
- 共享 DB 事务的用例不加 `t.Parallel`，或换独立库。
- 子测试并行时，Go 1.22 以下循环变量要写 `tt := tt`。

## golden 文件与 fixture

- 复杂输出（JSON、SQL、模板）用 golden，放 `testdata/<name>.golden`。
- 用 `-update` flag 显式更新，例如 `var update = flag.Bool("update", false, "")`；禁自动覆盖 golden，自动写入会把回归当新基准。
- golden 文件入库，失败时输出可读 diff。
- 比较前先规范化时间戳与耗时、随机 ID 与 UUID、map 遍历顺序、机器相关绝对路径；规范化后仍不一致才算回归。

## race、缓存与集成测试

```bash
go test -race ./...                         # 涉及并发的包
go test -count=1 ./pkg/...                  # 关缓存，返工验证
go test -tags integration ./...             # 集成测试
go test -run 'TestIssue' ./internal/handler # 受影响用例
```

- `-race` 只给涉及并发的包，全量跑成本高；返工验证加 `-count=1` 关缓存，避免读到旧结果。
- 集成测试文件头写 `//go:build integration`，默认 `go test ./...` 不跑。
- 依赖真实外部服务时用环境变量开关（如 `TEST_DATABASE_URL`），缺失就 `t.Skip` 说明原因；`t.Skip` 只用于环境不具备，不用于「还没写」。

## 基准与模糊测试

- 基准用 `-bench` 加 `benchstat` 对比多样本，不靠单次数字；setup 后调 `b.ResetTimer()`，循环内调 `b.ReportAllocs()` 看分配。
- 模糊测试适合解析器、协议与输入校验；发现 crash 的用例进种子语料并入库。

## 覆盖率

- 覆盖率看关键路径，不追 100%；无断言的执行也算覆盖，行覆盖率不证明行为正确。
- 新增代码看 diff 覆盖更有约束力，优于看总量。
- 覆盖率 ratchet（阈值只升不降）是项目工程标准的一部分，按项目脚手架的配置执行。
- 覆盖率命令见 [patterns.md](references/patterns.md) 的覆盖率一节。
