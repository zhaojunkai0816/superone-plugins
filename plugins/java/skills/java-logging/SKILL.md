---
name: java-logging
description: "当用户要打日志、选日志级别、用 SLF4J、加 TraceId 或 MDC、自建操作日志切面或日志脱敏时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# Java 日志规范

只用 SLF4J 门面（`@Slf4j`），禁 import 实现类（`ch.qos.logback.*` / `org.apache.logging.log4j.*`），禁另引冲突日志库。

## 分级

DEBUG、TRACE 生产关闭，仅本地或排障经 `logging.level.<包>=DEBUG` 临时开启，用完即收。

- ERROR：系统级故障、需人工介入，影响可用性或数据一致性且无法恢复。
- WARN：可恢复异常、降级、意料外边界。
- INFO：关键业务节点与生命周期，生产主级别。

分不清 INFO 与 WARN 时：需关注的降级或可恢复异常记 WARN；纯业务或生命周期节点且无异常记 INFO；影响可用性且无法恢复记 ERROR。业务信息至少 INFO 或 DEBUG，禁落 TRACE。场景到级别的完整对照查分级速查表。

## 异常打印

异常作最后一个参数（`log.error(msg, e)`），SLF4J 自动打堆栈。禁 `e.printStackTrace()`、`System.out`、`System.err`：不走日志框架，无 traceId、无级别、不落文件。循环内、高频路径的 DEBUG / TRACE 先判级别启用，防参数昂贵。

## TraceId 链路：用 MDC，不手拼

请求入口把 traceId 写入 MDC，pattern 用 `[%X{traceId}]` 自动带出，禁在消息里手拼 traceId。跨服务经拦截器透传，异步线程用 MDC 装饰器透传，MDC 用完即清。生成与回收归 Filter 或工具类收口，禁业务代码手写 `MDC.put`。

## 操作日志与审计

入参、出参、耗时优先用操作日志切面自动打，不在每个方法手写「开始 / 结束 / 耗时」。关键写操作叠审计日志切面留痕。注解覆盖不到的分支、循环、降级再手写，手写同样遵守分级与打印规则。

## 脱敏

敏感信息不进日志：不记、走日志脱敏器、或只记掩码。禁把整个 Request、Response 实体 `toString()` 进日志。

## 各层职责

web 记入口摘要与鉴权失败，biz 记流程节点与降级，domain 少记（领域逻辑纯净），infra 记外部调用失败与 SQL 异常。500 类响应不向客户端泄堆栈，详情仅写日志。

## 细节与实现

分级速查表、特殊场景对照、生产配置、异常打印守卫，以及 TraceId 过滤器、MDC 装饰器、操作与审计切面、日志脱敏器的实现和踩坑，见 [`references/logging-templates.md`](references/logging-templates.md)。
