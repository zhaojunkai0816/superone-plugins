---
name: java-concurrency-guard
description: "当用户要防超卖、防重复提交、加分布式锁、做幂等、接口限流或熔断降级，或要自建防护注解时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# 防并发、防重与流量防护

四类防护各防一类问题，不能互相替代：分布式锁防资源互斥，幂等防重复提交，限流防流量打爆，熔断防下游故障扩散。项目已有防护基建就先 Grep 复用，没有就按「如何自建防护注解」自建方法注解加切面。

## 按需求选防护件

| 需求现象 | 用什么 | 怎么防 | 失败时 |
| --- | --- | --- | --- |
| 同一资源同时只能有一个在改（防超卖） | 分布式锁 | 可重入锁，方法执行期持有，finally 释放，watchdog 续期 | 抛锁冲突业务异常 |
| 短时间不许再来一次（防连点、防抖） | 幂等 token | Redis token 抢占，固定 TTL 窗口，方法结束不释放 | 抛请勿重复提交业务异常 |
| QPS 或并发超上限 | 限流 | 令牌桶，按用户、IP 或接口维度 | 抛请求过于频繁业务异常 |
| 下游失败率或慢调用率高 | 熔断 | 状态机 CLOSED、OPEN、HALF_OPEN，OPEN 直接拒绝 | 抛服务暂不可用业务异常 |

锁和幂等最容易混，因为两者都占一个 Redis 键，但生命周期不同：

- 锁的生命周期跟方法走，方法一返回锁就释放。用它防连点，第一次返回后锁没了，第二次立即拿到锁再落库，防不住。
- token 的生命周期跟 TTL 走，方法返回不释放，TTL 内第二次提交直接被拦。用它防超卖，TTL 一过照样并发，而且粒度是「同一业务标识的重复请求」，不是资源互斥。

判断口诀：「同一时刻只能一个在改」用锁，「短时间内不许再来一次」用幂等。既互斥又防重的场景（比如下单）两个叠在同一个方法上。

## 如何自建防护注解

统一形态是方法注解加 SpEL key 加 AOP 切面，拦截后抛业务异常（HTTP 200 加业务码，前端直接展示 message）：

1. 定义注解：`key()` 写 SpEL（必须含业务维度）、`expireTime()`、`message()`、`waitTime()` 按需，另配 `@Retention(RUNTIME)`、`@Target(METHOD)`。
2. 写切面：`@Around` 解析 SpEL 得运行期 key（`SpelExpressionParser` 加方法参数名解析），抢锁或抢占 token 失败时抛业务异常，成功则 `proceed()`，finally 释放。
3. 底层选件：
   - 锁用 Redisson `RLock`，可重入，watchdog 默认续期；释放校验持有者，禁绕过切面手动操作 `RedissonClient`。
   - 幂等用 `RBucket.trySet` 原子抢占（不要用 `RLock`，原因见「按需求选防护件」），token 不主动释放，靠 TTL 过期。
   - 限流用 Bucket4j 令牌桶，熔断用 Resilience4j 状态机。

完整的注解、切面、SpEL 解析器、Redisson/Bucket4j/Resilience4j 实现模板见 [`references/guard-templates.md`](references/guard-templates.md)（类名包名按项目改）。

## 各防护件要点

锁：

- key 必须含业务维度（如 `'order:' + #orderId`），固定 key 等于全局串行化。
- watchdog 默认开启，靠它防宕机死锁，别手动设很短的 `expireTime`；只有业务上限明确可知才显式设。
- 锁里只放必须互斥的资源操作，不包整个请求；标在 biz 编排或 domain 服务方法上，不标 Controller。

幂等：

- key 含业务维度（单号、表单 id）；按用户隔离时加 userScoped。
- TTL 按业务节奏定，提交类五到十秒；用户改完重新提交属于新 key、新窗口，别误伤。
- Redis 不可用时按业务代价定 fail-open 还是 fail-close：防重是增强不是依赖，默认 fail-open；资金扣减类 fail-close 加人工对账。

限流与熔断：

- 维度按用户、IP 或接口分，公开接口按 IP 严、登录后按用户松。
- 单机令牌桶是每实例各自限流，四实例各配 100 QPS 名义 400；要全局精确配额才上分布式方案。
- 熔断标在对外部依赖的调用上，不包自家纯内存逻辑；熔断拒绝是业务级主动拒绝，要和中间件不可达的系统级 500 区分。
- 限流、熔断状态在实例内存里，重启清零，是预期行为。

## 常见坑

AOP 自调用失效、SpEL key 漏业务维度、维度太粗、防护当事务边界、三层防线缺一层、mock 编译报错等高频坑与正反例，见 [references/guard-templates.md](references/guard-templates.md) 的「常见坑与正反例」。

## 错误码与前端协作

四类拦截都走业务级语义：HTTP 200 加业务码，message 直接展示。

| 拦截 | 业务码段 | 前端动作 |
| --- | --- | --- |
| 锁冲突 | 20002 段 | 直显「操作冲突，请重试」 |
| 幂等拦截 | 20003 | 直显「请勿重复提交」，不重试 |
| 限流 | 20004 | 直显「请求过于频繁」，退避后重试 |
| 熔断 OPEN | 20005 | 直显「稍后重试」，不立即重试 |

前端按 code 分支，不 parse message；message 可由注解属性覆盖，code 保持稳定分段。新增防护拦截类型时先落业务码枚举（20000 段的领域子段），不复用既有码。

## 开启虚拟线程后的纪律

基线 Java 21 之后，IO 密集服务可开虚拟线程（`spring.threads.virtual.enabled=true`），四类防护语义不变，多四条纪律：

- synchronized 会 pin 住载体平台线程（JDK 21 未解决 pinning）。块内有文件 IO、大缓冲拷贝或下游调用时，换 `ReentrantLock` 或挪出同步块。
- ThreadLocal 不挂重物，虚拟线程按请求海量创建，重对象随线程量线性放大内存。
- 不池化虚拟线程，用 `Executors.newVirtualThreadPerTaskExecutor` 或 `Thread.ofVirtual()`。
- CPU 密集型服务不要开，虚拟线程只救 IO 等待；真瓶颈是 DB 连接池、信号量、下游配额。

## 验证清单

- [ ] 需求语义选对：互斥用锁，防重用幂等，限流用 rate，熔断用 circuit。
- [ ] SpEL key 含业务维度，没有固定 key。
- [ ] 锁用 watchdog 缺省，显式 expireTime 有业务上限依据。
- [ ] 幂等 token 没被手动释放，fail-open/close 与业务代价匹配。
- [ ] 调用路径走代理，没有同类自调用。
- [ ] 关键资源在 DB 层还有乐观锁兜底。
- [ ] 拦截错误码落在业务段，message 可直接展示。
