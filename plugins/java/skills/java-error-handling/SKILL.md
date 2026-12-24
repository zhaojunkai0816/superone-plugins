---
name: java-error-handling
description: "当用户抛业务异常、设计错误码、写全局异常处理器、定 HTTP 状态码与响应体 code 的分层，或问错误怎么返回前端时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# 错误响应与异常体系

项目已有异常基建（Grep `@RestControllerAdvice`、统一响应体、业务异常类）就复用，没有就按本文的架构自建。具体类名与实现模板见 [references/error-infrastructure.md](references/error-infrastructure.md)、[references/global-exception-handler.md](references/global-exception-handler.md)，类名按项目改。

## 两层机制：HTTP 状态码和响应体 code

两类问题用两层表达，不混用：

| 层 | 承载 | 语义 |
| --- | --- | --- |
| HTTP 状态码 | 传输、协议层 | 通信或系统层是否成功 |
| 响应体 `code` | 业务层 | HTTP 200 下业务执行的结论 |

- HTTP 层：200 成功，400 参数坏，401 未认证，403 无权限，404 不存在，500 服务器错。
- 业务层：按域分段的数字码，码值绑定中文文案。
- 判断：用户改一改输入就能过的失败是业务级（200 加 code），其余（请求本身坏、系统坏）走 4xx 或 5xx。

正例：余额不足、状态机非法转移 → 业务异常 → HTTP 200 + 业务码；JSON 不可读、校验失败 → 400 + 参数码；令牌失效 → 401；已登录无权限 → 403；DB 故障、未预期异常 → 500 + 通用文案。

反例：业务校验抛 RuntimeException → 落 500 兜底，前端当系统故障；余额不足返 500 → 业务失败塞进通信层；所有错误都 200 字符串 → 网关、监控、重试失明。

## 统一响应体

- 结构 `{code, message, data}`，全 API 统一；`code = 0` 是唯一成功码，非 0 即失败。
- 只走静态工厂（`success(data)` / `fail(code)`），不散落手拼数字和文案。
- `message` 可直接展示给用户；中文文案和 code 绑定在错误码枚举里，只定义一次；动态内容由抛出方覆盖 message，code 保持稳定。
- 前端靠 code 分支，不 parse message。
- 字段级校验错误用 `data` 携带 `{字段名 → 错误消息}`，不拼进 message。

## 异常分层：业务代码抛什么

按失败性质选异常类型：

- 业务异常：业务规则不通过，预期内失败（状态机非法转移、幂等拦截），映射 200。
- 参数异常：非 JSR-303 覆盖的语义级参数错误，映射 400。
- 系统异常：DB、文件存储、模板渲染等基础设施故障，包装底层异常抛出，映射 500。
- 认证异常族：令牌过期、无效、吊销，映射 401。

自建异常基类三个要点：继承 `RuntimeException`（非受检，不污染 throws）；`code` 存 `int` 不存枚举（跨序列化和日志不耦合枚举）；code 与 message 收敛进异常，全局处理器只 `getCode()` / `getMessage()` 组装响应。

核心纪律（AI 最易犯）：

- Controller、Service 不手写 `return fail(...)`，也不 catch 转 fail，统一走全局处理器。
- 不裸抛 `RuntimeException` / `IllegalArgumentException` 表达业务失败，一律抛项目异常体系，裸抛会落 500 兜底。
- 失败一律抛异常，不用 null / -1 / false 魔法值。

## 错误码分段

- 用错误码接口加锚点枚举：`getCode()` / `getMessage()` 把数字码和中文文案绑定在同一个枚举项，业务层只传枚举，禁散落硬编码。
- 分段每段预留容量：

| 段 | 语义 |
| --- | --- |
| 0 | 成功 |
| 10000–10999 | 参数错误 |
| 11000–11999 | 认证与权限 |
| 20000–29999 | 业务规则 |
| 30000–39999 | 系统基础设施 |
| 90000–99999 | 未知兜底 |

- 领域子段按域分配（如 20010–20019 工作空间、20040–20049 文件），同域聚一起，不撞码。
- 多域按限界上下文拆枚举，一个业务域一个枚举，都实现错误码接口；禁全应用一个枚举收编（单文件热点、域间无编译边界）。拆多枚举配全量唯一性测试，扫描全部实现断言码值不重复。
- 共享码表只放契约信息：枚举项注释只写码值语义、默认用户文案、归属段、前端动作，禁写 story、ADR、内部决策。
- 内部技术分诊码禁塞进 API 码表；禁预占未落地功能的码值；专用码优先，兜底码不滥用。
- 业务唯一性冲突走业务码加 200，别落 SQL 约束违反的 500。

## 全局异常处理器

用一个 `@RestControllerAdvice` 收口全部异常到响应的转换：

| 异常 | HTTP | body code |
| --- | --- | --- |
| 认证异常族 | 401 | 各自认证码 |
| AccessDeniedException | 403 | 权限码 |
| 业务异常 | 200 | 自带业务码 |
| 参数异常 | 400 | 自带参数码 |
| MethodArgumentNotValid / BindException | 400 | 参数码 + 字段 map |
| 请求格式类（HttpMessageNotReadable 等） | 400 | 参数码 |
| 上传超限 | 400 | 参数码 + 友好文案 |
| NoResourceFoundException | 404 | 不存在码，日志 DEBUG |
| SQL 约束违反 | 500 | 系统码，通用文案 |
| 系统异常 | 500 | 自带系统码，ERROR + 异常对象 |
| RuntimeException / Exception | 500 | 兜底码，堆栈只写日志 |

- 500 类响应绝不向客户端泄露堆栈、SQL、类名，统一通用文案，详情带 traceId 进日志。

异常基类、错误码接口、统一响应体模板见 [`references/error-infrastructure.md`](references/error-infrastructure.md)；全局异常处理器完整模板见 [`references/global-exception-handler.md`](references/global-exception-handler.md)（类名按项目改）。

## 高频坑

过滤器异常到不了 @RestControllerAdvice、认证三码 catch 顺序、沿 cause 链识别、异步异常静默丢、新异常漏加 handler 这几类高频坑与正反例，见 [references/global-exception-handler.md](references/global-exception-handler.md) 的「常见坑与正反例」。核心判据：任何 Filter、Interceptor 或异步任务里的可失败逻辑，都要说得出「这里抛了谁接」，接不到就就地处理。

## 新增错误类型的路径

三选一：

1. 新业务错误码：在该域错误码枚举加项，落本域子段；业务代码抛业务异常，自动 200 加 code，不动处理器。
2. 新通信或系统级异常：在全局处理器加 `@ExceptionHandler`，按语义返 400、401、403、404 或 500。
3. 前端有文案映射的码：同步前端请求层的码到文案、动作映射。

同一错误只走一条路径（加了业务码就别再加 handler，反之亦然）。改动后自检：新错误从哪抛、谁接、落哪个 HTTP 码，说得出链路才算改完。

## 验证清单

- [ ] 该失败是业务级（200+code）还是通信或系统级（4xx/5xx）已判定，不混用。
- [ ] 业务代码抛项目异常体系，不裸抛 RuntimeException、不手写 return fail、不 catch 转 fail。
- [ ] 拆多枚举时全量唯一性测试在。
- [ ] 新通信或系统级异常已加 @ExceptionHandler，落点 HTTP 码语义对。
- [ ] 过滤器或异步任务里的可失败逻辑就地处理，说得出谁接、落哪个码。
- [ ] catch 顺序先子类后父类，识别异常沿 cause 链找项目异常。
- [ ] 500 类响应通用文案不泄堆栈、SQL、类名，详情带 traceId 进日志。
