# 防护四件套自建模板（锁 / 幂等 / 限流 / 熔断）

> 项目没有等价防护基建（Grep `@DistributedLock`、`@Idempotent` 等无命中）时，按本模板自建，内容是注解、切面和共用的 SpEL 解析。装配注册（imports、开关、条件守卫）不在本文件，本文件只给防护本体。类名和包名按项目改。

## 共用 SpEL key 解析器（带缓存）

```java
/** SpEL key 解析：字面量 / #param / 嵌套字段 / 方法调用，Expression 缓存防重复解析。 */
public class SpelKeyParser {

    private final ExpressionParser parser = new SpelExpressionParser();
    private final ParameterNameDiscoverer nameDiscoverer = new DefaultParameterNameDiscoverer();
    private final ConcurrentMap<String, Expression> cache = new ConcurrentHashMap<>();

    public String parse(String keyExpr, Method method, Object[] args) {
        Expression expr = cache.computeIfAbsent(method.toGenericString() + "|" + keyExpr,
                k -> parser.parseExpression(keyExpr));
        EvaluationContext ctx = new MethodBasedEvaluationContext(
                null, method, args, nameDiscoverer);
        return String.valueOf(expr.getValue(ctx));
    }
}
```

复用判据（见 `java-autoconfigure`「SPI 与可选协作」）：多个防护模块共用一份解析器时，单向依赖可复用；会成环各自带一份。

## @DistributedLock（短持有 + watchdog）

```java
/** 分布式锁注解：key 为 SpEL（必须含业务维度），waitTime 抢锁等待，expireTime=-1 启用 watchdog。 */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface DistributedLock {
    String key();
    long waitTime() default 3;          // 秒：抢不到锁的排队上限
    long expireTime() default -1;       // 秒：-1=watchdog 自动续期；>0=固定持有到期强释
    String message() default "操作冲突，请稍后重试";
}
```

```java
/** 锁切面：解析 key → 加锁 → 执行 → finally 释锁。 */
@Aspect
@RequiredArgsConstructor
public class DistributedLockAspect {

    private final String keyPrefix;
    private final SpelKeyParser spelKeyParser;
    private final LockOperator lockOperator;

    @Around("@annotation(distributedLock)")
    public Object around(ProceedingJoinPoint pjp, DistributedLock distributedLock) throws Throwable {
        String key = keyPrefix + spelKeyParser.parse(distributedLock.key(),
                ((MethodSignature) pjp.getSignature()).getMethod(), pjp.getArgs());
        if (!lockOperator.tryLock(key, distributedLock.waitTime(), distributedLock.expireTime())) {
            throw new BizException(CommonResultCode.LOCK_CONFLICT, distributedLock.message());  // HTTP 200 + 业务码
        }
        try {
            return pjp.proceed();
        } finally {
            lockOperator.unlock(key);    // finally 必释；释放安全由实现校验持有者
        }
    }
}
```

```java
/** 锁操作接口：抽接口便于单测 mock；Redisson 实现（可重入锁 + watchdog）。 */
public interface LockOperator {
    boolean tryLock(String key, long waitTimeSeconds, long expireTimeSeconds);
    void unlock(String key);
}

public class RedissonLockOperator implements LockOperator {
    private final RedissonClient redisson;

    @Override
    public boolean tryLock(String key, long waitTime, long expireTime) {
        RLock lock = redisson.getLock(key);
        try {
            // leaseTime=-1 → watchdog 自动续期
            return lock.tryLock(waitTime, expireTime, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    @Override
    public void unlock(String key) {
        RLock lock = redisson.getLock(key);
        if (lock.isHeldByCurrentThread()) {   // 只释自己持有的，防误释他人锁
            lock.unlock();
        }
    }
}
```

## @Idempotent（长持有 token，TTL 不释放）

```java
/** 幂等注解：TTL 窗口内同 key 第二次提交直接拦截。 */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface Idempotent {
    String key();                          // SpEL，含业务维度
    boolean userScoped() default false;    // 叠加用户维度（同业务不同用户互不干扰）
    int expireTime() default 5;            // 秒：幂等窗口（提交类 5-10s）
    String message() default "请勿重复提交";
}
```

```java
/** 幂等切面：trySet 抢占（SET NX EX 原子语义），抢到放行、抢不到拦截。 */
@Aspect
@RequiredArgsConstructor
public class IdempotentAspect {

    private final String keyPrefix;
    private final SpelKeyParser spelKeyParser;
    private final IdempotentTokenStore tokenStore;
    private final IdempotentUserResolver userResolver;   // SPI：Noop 兜底，security 在类路径时给真实实现

    @Around("@annotation(idempotent)")
    public Object around(ProceedingJoinPoint pjp, Idempotent idempotent) throws Throwable {
        String key = keyPrefix + spelKeyParser.parse(idempotent.key(),
                ((MethodSignature) pjp.getSignature()).getMethod(), pjp.getArgs());
        if (idempotent.userScoped() && userResolver.resolveUserId() != null) {
            key += ":u:" + userResolver.resolveUserId();
        }
        if (key.length() > 128) {
            key = DigestUtils.md5DigestAsHex(key.getBytes());   // 超长摘要，防 Redis key 过长
        }
        // trySet 原子抢占：TTL 内不释放、方法结束不释放、到期自然失效
        if (!tokenStore.tryAcquire(key, idempotent.expireTime())) {
            throw new BizException(CommonResultCode.IDEMPOTENT_REJECTED, idempotent.message());
        }
        return pjp.proceed();      // 抢到即放行；token 不在 finally 删，删了幂等窗口就穿了
    }
}
```

```java
/** token 存取接口：fail-open 开关在实现里（Redis 异常 → 放行/拦截按配置）。 */
public interface IdempotentTokenStore {
    boolean tryAcquire(String key, int ttlSeconds);
}

public class RedissonTokenStore implements IdempotentTokenStore {
    private final RedissonClient redisson;
    private final boolean failOpen;    // true=Redis 挂了放行（默认）；资金类配 false 拦截

    @Override
    public boolean tryAcquire(String key, int ttlSeconds) {
        try {
            RBucket<String> bucket = redisson.getBucket(key);
            return bucket.trySet("1", ttlSeconds, TimeUnit.SECONDS);   // Redis 原子 SET NX EX
        } catch (Exception e) {
            return failOpen;           // 防护是增强不是依赖；代价高的业务改 fail-close
        }
    }
}
```

## @RateLimit（令牌桶，SpEL 维度）

```java
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface RateLimit {
    String key() default "";            // SpEL 维度：空=按方法；'#userId'/'#ip' 按维度
    int capacity() default 100;         // 桶容量（突发上限）
    int refillTokens() default 10;      // 每周期补充令牌数
    int refillPeriodSeconds() default 1;
    String message() default "请求过于频繁，请稍后重试";
}
```

```java
/** 限流切面：Bucket4j 单机内存令牌桶——多实例各自限流（全局精确配额需分布式方案）。 */
@Aspect
@RequiredArgsConstructor
public class RateLimitAspect {

    private final ConcurrentMap<String, Bucket> buckets = new ConcurrentHashMap<>();

    @Around("@annotation(rateLimit)")
    public Object around(ProceedingJoinPoint pjp, RateLimit rateLimit) throws Throwable {
        String key = bucketKey(pjp, rateLimit);      // 方法签名 [+ SpEL 维度值]
        Bucket bucket = buckets.computeIfAbsent(key, k -> Bucket.builder()
                .addLimit(Bandwidth.classic(rateLimit.capacity(),
                        Refill.greedy(rateLimit.refillTokens(),
                                Duration.ofSeconds(rateLimit.refillPeriodSeconds()))))
                .build());
        if (!bucket.tryConsume(1)) {
            throw new BizException(CommonResultCode.RATE_LIMITED, rateLimit.message());
        }
        return pjp.proceed();
    }
}
```

## @CircuitBreaker（resilience4j 状态机）

```java
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface CircuitBreaker {
    String name();                       // 熔断器名 = 依赖标识（如 "third-party-sms"）
    float failureRateThreshold() default 50f;   // 失败率 %
    int slidingWindowSize() default 10;         // 统计窗口调用数
    String message() default "服务暂不可用，请稍后重试";
}
```

```java
/** 熔断切面：标在「对外部依赖的调用」上（客户端方法），不包自家纯内存逻辑。 */
@Aspect
@RequiredArgsConstructor
public class CircuitBreakerAspect {

    private final CircuitBreakerRegistry registry;   // resilience4j：单机状态机，重启清零

    @Around("@annotation(cb)")
    public Object around(ProceedingJoinPoint pjp, CircuitBreaker cb) throws Throwable {
        io.github.resilience4j.circuitbreaker.CircuitBreaker breaker =
                registry.circuitBreaker(cb.name(), io.github.resilience4j.circuitbreaker
                        .CircuitBreakerConfig.custom()
                        .failureRateThreshold(cb.failureRateThreshold())
                        .slidingWindowSize(cb.slidingWindowSize())
                        .build());
        try {
            return breaker.executeSupplier(() -> { try { return pjp.proceed(); }
                    catch (Throwable t) { throw new RuntimeException(t); } });
        } catch (CallNotPermittedException e) {      // OPEN 期间直接拒绝（快速失败）
            throw new BizException(CommonResultCode.CIRCUIT_BREAKER_OPEN, cb.message());
        }
    }
}
```

## 常见坑与正反例

### AOP 自调用失效

- 反例：同类里 `this.method()` 调用带防护注解的方法，不走 Spring 代理，注解全部失效。
- 正例：防护方法从外部 Bean 调入，或自注入代理；注解不生效先查调用路径。

### SpEL key 丢了业务维度

- 反例：`key = "'order'"` 忘了 `+ #orderId`，所有请求共用一把锁或一个 token，结果全局串行或全局只能提交一次。
- 正例：`key = "'order:' + #orderId"`，key 含业务维度。

### key 维度太粗

- 反例：`'deduct:'` 不带商品 id，不同商品互相卡住。
- 正例：`'deduct:' + #skuId`，维度和被保护的资源一致。

### 拿防护注解当事务边界

- 反例：以为加了锁或幂等就不用 `@Transactional`，方法内多步 DB 操作非原子。
- 正例：锁和幂等不等于事务，多步 DB 操作该加 `@Transactional` 照加。

### 三层防线缺一层

- 反例：只有应用层锁，并发窗口或新代码漏加锁时直接覆盖写。
- 正例：应用层锁负责互斥、业务层幂等负责防重、DB 层乐观锁 `@Version` 兜底，关键资源三层都齐。

### 测试 mock 编译报错

- 反例：`RBucket<String>` 泛型不协变，`when(...).thenReturn(...)` 直接编译报错。
- 正例：改用 `doReturn(...).when(bucket).trySet(...)`。
