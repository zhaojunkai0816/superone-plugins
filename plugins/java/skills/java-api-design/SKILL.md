---
name: java-api-design
description: "REST 接口设计与契约产出物组织。当用户设计 REST 接口、定 URL 与方法、分页、错误码、幂等、接口版本或组织契约文档时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# REST 接口设计与契约产出物

## 决策分支

设计接口前先落这三个判断：

- 业务失败走 200+业务码还是 4xx：
  - 用户改一下输入就能过 → 业务级 HTTP 200 + 业务码。
  - 请求本身坏或系统坏 → 4xx / 5xx。
- 本次变更是否升版本：
  - 删字段、改语义、改必填 → 不兼容，升大版本。
  - 加可选且有默认值的字段 → 兼容，不升。
- 列表翻页用 offset 还是游标：
  - 数据变动频繁或深翻页 → 游标。
  - 否则 offset。

## 跨端序列化约定（团队硬约定）

- Long 雪花 ID 一律 String 序列化（超过 JS `Number.MAX_SAFE_INTEGER`，前端会截断）。
- 金额用分（整数）存储与传输，字段名带单位语义（`amountInCents`），不用浮点。
- 枚举用字符串名（`"PAID"`）不用序号：加枚举值不炸老客户端。
- 时间是 ISO-8601 UTC 或毫秒时间戳，全 API 统一一种；字段命名 camelCase 统一。
- 可空字段给默认值或文档标注。

## URL 与请求头

- 资源路径写复数名词（`/users`、`/admins`、`/organization`），权限分组走安全规则、不写进路径段；全局前缀 `/api` 只配置一次（给本应用 `@RestController` 统一加前缀），控制器只写资源路径，禁每个类重复 `/api` 或 `/api/admin/...`。
- 每个接口显式写唯一 `operationId`（`@Operation(operationId = "...")`）——它是前后端契约标识（前端端点语义键来源）：`<资源><动作>` camelCase，资源前缀 = 类级路由首段转 camelCase（`/users` → `users`、`/login-logs` → `loginLogs`、`/public/...` → `public`）；动作词受控：集合查询 `List`、按 id 单资源 `Detail`、单例配置 / 二进制资产 `Get`、创建 / 编辑 `Create` / `Update`、领域动作 `Enable` / `Disable` / `Unlock` / `ResetPassword` / `Assign` / `Revoke` / `Export` 等；全局唯一、跨 Controller 不复用；禁依赖 springdoc 自动方法名（重名会变 `list_1` / `detail_1`）。后端加反射契约测试校验格式与唯一性，前端与测试的端点常量按 `operationId` 生成。
- HTTP 方法只用 GET 与 POST：查询用 GET（无副作用、可缓存），创建 / 更新 / 删除 / 状态迁移 / 批量等一切写操作用 POST；禁 PUT / PATCH / DELETE。
- 层级最多两层，更深关系用查询参数（`GET /orders?userId=x`）；状态机迁移、删除等无法映射为资源名的动作，用「子资源 + 动词」收敛到一处：`POST /orders/{id}/cancellation`、`POST /orders/{id}/deletion`。
- 自定义头不加 `X-` 前缀（RFC 6648）：用描述性名（`Idempotency-Key`、`Request-Id`、`Trace-Id`）；对接既有事实标准头（网关 `X-Forwarded-For` 等）照旧跟对方走。

## 错误响应与状态码

- 响应结构 `{code, message, data}`：`code` 业务错误码、`message` 用户可读、`data` 可选（字段级校验错误放这里）。前端靠 `code` 分支，不 parse `message`。
- 校验错误给字段级明细：哪个字段、错在哪、收到什么值，不是一句 invalid。
- 错误信息不泄漏内部细节（栈 / SQL / 类名），见安全编码红线；业务失败边界见「决策分支」。

## 分页 / 过滤 / 排序

- 列表必须分页：默认 `page=1&page_size=20`，`page_size` 服务端设上限（≤100）。
- 响应结构 `items` + `total` + `page` + `page_size`，字段名全 API 统一（Grep 项目既有分页对象照办）。
- 过滤走查询参数（`?status=PAID&type=X`）；排序 `?sort=created_at:desc`，排序字段白名单（防任意列名进 SQL，见注入红线）。
- 深翻页 / 数据变动频繁用游标（`?cursor=xxx`，offset 深了会漏重）。

## 方法语义与幂等

- GET 只读、无副作用、幂等可重试；写操作一律 POST（含更新与删除），路径用资源名词，动作走子资源（见「URL 与请求头」）。
- POST 默认不重试；支付 / 下单等重试敏感写操作加幂等键（客户端生成 `Idempotency-Key` 头或业务单号，服务端查重返回原结果）。
- 乐观锁：更新带版本号（`If-Match: v3` 或 body 的 `version`），冲突返 409，防 ABA 覆盖。
- 重复创建判重：唯一约束 + 冲突返 409 带已有资源 id。

## 批量与异步

- 批量接口 `POST /orders/batch-retrieval`：批量上限 + 部分失败结构（每项独立 success / error），不是全成全败。
- 耗时操作（导出 / 报表）：202 + 任务资源（`POST /exports` 返 202 带 `/exports/{id}`），前端轮询任务状态。

## 版本与兼容

- URL 版本（`/api/v1/`）最直白，起步首选；Header 版本留给纯 API 平台。
- 升不升版本按「决策分支」判据；废弃走两步：标 `Deprecated` 头 + 文档公告，观察调用量归零，下个大版本删。
- DTO 与内部领域模型分开：API 结构不镜像数据库表，内部重构不破坏契约。

## 反模式

- 路径写动词式 RPC（`POST /createUser`）：方法虽只用 GET/POST，路径仍用资源名词（`POST /users`），动作走子资源（`POST /orders/{id}/cancellation`），否则网关与监控无法按资源归类。
- 用 500 表达业务失败：5xx 触发基础设施告警与网关重试，业务错被当系统故障。
- 前端靠 `message` 分支：文案随时改，一改分支全炸。
- 深层过滤加深嵌套：URL 层级膨胀，权限与路由规则难表达。
- 雪花 ID 传 Long：JS Number 截断成全 0 或错位。
- 实现后手工逐字段镜像契约文档：字段表与代码必然漂移，失真的契约比没有更害人。

## 契约产出物组织

产出或重组契约文档（设计期契约、技术方案里的 API 契约、契约知识库落位）时读 [contract-deliverables.md](references/contract-deliverables.md)。仅做接口设计评审、不出契约产物时不加载。

三条主干：

- 真相源随阶段切换：设计期契约文档是唯一真相（完整字段表落知识库，含溯源）；实现后代码 / OpenAPI 是可执行真相，文档瘦身为契约知识，不再逐字段镜像维护。
- 拆分档位信号触发，默认最粗够用档：跨域或端点 >12 → 总览 + 域文件；域文件 >500 行按资源拆；单端点契约 >150 行独立成文件。
- 全局约定单一真相源：分页 / 错误结构 / 幂等 / 序列化约定只在总览定义一次，域文件引用不复述。
