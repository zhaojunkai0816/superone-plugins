# 日志细节、实现与踩坑

> 类名与包路径按项目实际改，结构照抄。

## 分级速查表

| 场景 | 级别 | 要点 |
| --- | --- | --- |
| DB、Redis、MQ 连接失败，外部服务不可达 | ERROR | 带堆栈 |
| RuntimeException、系统异常兜底 | ERROR | 带堆栈 |
| 启动失败、Bean 装配失败 | ERROR | 带堆栈 |
| 用户输入非法、参数校验失败 | INFO | 配合响应体 code |
| 业务规则拒绝（状态机非法转移、前置条件不满足） | WARN | 配合响应体 code |
| 缓存未命中回源、重试成功 | WARN | 堆栈按频次取舍 |
| 限流触发、降级兜底、过滤器链异常 | WARN | 消息即可 |
| 审计队列满丢弃、异步任务拒绝 | WARN | 记丢弃计数 |
| 接口入口出口摘要、状态流转 | INFO | 自包含 |
| 生命周期事件（启动、就绪、关闭）、异步任务结果 | INFO | 自包含 |
| 定时任务启动、完成摘要 | INFO | 耗时、处理量 |
| 中间计算、分支命中、SQL 参数、第三方明细 | DEBUG | isDebugEnabled 守卫 |
| MDC 读写、单循环逐条、底层探针 | TRACE | 仅排障 |
| 入参、出参、耗时 | INFO | 经操作日志切面，自动脱敏 |

## 特殊场景

| 场景 | 级别 | 要点 |
| --- | --- | --- |
| MQ 消费成功 | INFO | topic、tag、处理量 |
| MQ 不可恢复 | ERROR | 带堆栈 |
| 定时任务启动 / 完成 | INFO | 处理量、耗时 |
| 定时任务单条失败 | WARN | 带 id |
| 定时任务整体失败 | ERROR | 带堆栈 |
| 循环内逐条 | DEBUG | isDebugEnabled 守卫 |
| 循环外汇总 | INFO | 处理量 |
| 批量失败项 | WARN | 带索引 |
| 第三方调用前 | DEBUG | 脱敏 |
| 第三方调用失败 | ERROR | 加耗时 |
| 第三方超时 | WARN | 区分连接、读超时 |

## 生产配置

- root 用 INFO；第三方噪音压低到 WARN（`org.springframework`、`org.hibernate`、`com.zaxxer.hikari`）。
- 本项目包按需：本地、排障把项目根包开 DEBUG，生产收回 INFO。
- pattern 必含 `[%X{traceId}]`，否则 TraceId 写入 MDC 也带不出。
- 高并发服务用 `AsyncAppender` 包 FILE，控制台保持同步；滚动按天加按大小（如 100MB），`maxHistory` 30 天，`totalSizeCap` 防磁盘打爆。
- 禁生产只用 CONSOLE 不落文件，容器重启日志丢，无法聚合。

## 异常打印踩坑

反例：`e.printStackTrace();` 或 `System.out.println(...)`。
后果：不走日志框架，没有 traceId、没有级别、不落文件、无法聚合检索。
正例：`log.error("保存失败: code={}", code, e);`，异常作最后一个参数，由 SLF4J 打完整堆栈。

循环内、高频路径的反例：`log.debug("处理第 {} 条: {}", i, item);` 直接调。
后果：级别没开时仍会先构造参数（深序列化、大集合 toString），白白付成本。
正例：先判级别。

```java
if (log.isDebugEnabled()) {
    log.debug("处理第 {} 条: {}", i, item);
}
```

低频路径无需守卫，直接调。

## TraceId 过滤器

```java
public class TraceIdFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String traceId = Optional.ofNullable(req.getHeader("X-Trace-Id"))
                .orElseGet(() -> UUID.randomUUID().toString().replace("-", ""));
        MDC.put("traceId", traceId);
        res.setHeader("X-Trace-Id", traceId);
        try {
            chain.doFilter(req, res);
        } finally {
            MDC.remove("traceId");
        }
    }
}
```

反例：`log.info("[trace={}] 下单成功", traceId);` 在每条消息里手拼 traceId。
后果：pattern 已用 `[%X{traceId}]` 输出，手拼是重复，且容易漏拼、拼错。
正例：只 `log.info("下单成功");`，traceId 由 pattern 统一带出。

## MDC 透传装饰器

反例：手起 `Executors.newFixedThreadPool` 或 `@Async` 不配装饰器。
后果：子线程拿不到父线程 MDC，日志丢 traceId，链路断在异步边界。
正例：线程池用 MDC 透传装饰器拷贝上下文。

```java
public class MdcTaskDecorator implements TaskDecorator {
    @Override
    public Runnable decorate(Runnable runnable) {
        Map<String, String> ctx = MDC.getCopyOfContextMap();
        return () -> {
            if (ctx != null) MDC.setContextMap(ctx);
            try {
                runnable.run();
            } finally {
                MDC.clear();
            }
        };
    }
}
```

## 操作日志切面

```java
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD)
public @interface OperateLog {
    String value();
    String[] ignoreArgs() default {};
    boolean ignoreResult() default false;
}

@Aspect @Component
public class OperateLogAspect {
    @Around("@annotation(op)")
    public Object around(ProceedingJoinPoint pjp, OperateLog op) throws Throwable {
        long start = System.nanoTime();
        try {
            Object result = pjp.proceed();
            log.info("[{}] cost={}ms result={}", op.value(), cost(start),
                     op.ignoreResult() ? "-" : desensitize(result));
            return result;
        } catch (Throwable e) {
            log.error("[{}] failed cost={}ms", op.value(), cost(start), e);
            throw e;
        }
    }
}
```

反例：方法已标操作日志注解，方法体里再写「开始处理 / 处理结束 / 耗时 X ms」。
后果：切面已记 args、result、cost，手写是重复日志，刷屏且两处口径可能不一致。
正例：标了注解就不再手写耗时与入出参；只补充注解覆盖不到的分支与中间态。

## 审计切面与派发器

```java
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD)
public @interface AuditLog { String module(); String action(); }

public class AuditLogDispatcher {          // 异步投递本地队列或 MQ
    public void dispatch(AuditEvent event) { ... }
}
```

## 日志脱敏器

```java
public class LogDesensitizer {             // 字段名匹配加正则匹配
    public String desensitize(String text) { ... }
}
```

反例：`log.info("请求: {}", request);`，整个 Request 实体 `toString()`。
后果：实体带手机号、身份证、密码等敏感字段，明文进日志即泄漏，且大对象 toString 昂贵。
正例：走脱敏器，或只记关键字段（单号、状态），敏感字段打掩码。
