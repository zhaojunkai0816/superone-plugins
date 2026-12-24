# Redis 缓存自建模板（序列化配置 / 统一入口 / read-through）

> 项目没有等价基建（Grep `RedisTemplate` 封装、`RedisCacheOperations` 无命中）时，按本模板自建。装配注册（条件守卫、imports、开关）不在本文件。类名和包名按项目改。

## 模块骨架

```text
<cache-module>/
└── src/main/
    ├── java/.../
    │   ├── config/RedisConfig.java               # 连接工厂 + RedisTemplate 序列化
    │   ├── config/RedisConfigProperties.java     # nexusops.redis.* 连接参数
    │   ├── core/RedisCacheOperations.java        # 操作接口（统一入口契约）
    │   ├── client/RedisClient.java               # RedisTemplate 薄封装实现
    │   ├── client/RedisScriptExecutor.java       # Lua 脚本执行（原子复合操作）
    │   └── util/RedisUtils.java                  # buildKey 命名空间拼接
    └── resources/META-INF/spring/
        └── org.springframework.boot.autoconfigure.AutoConfiguration.imports
```

## 序列化配置（RCE 防线核心，逐行照抄口径）

```java
@Configuration
@EnableConfigurationProperties(RedisConfigProperties.class)
public class RedisConfig {

    /** Lettuce 连接工厂（Spring Boot 默认客户端：NIO、线程安全、单连接复用）。 */
    @Bean
    public RedisConnectionFactory redisConnectionFactory(RedisConfigProperties properties) {
        RedisStandaloneConfiguration config = new RedisStandaloneConfiguration();
        config.setHostName(properties.getHost());
        config.setPort(properties.getPort());
        config.setUsername(properties.getUserName());
        config.setPassword(properties.getPassword());
        config.setDatabase(properties.getDatabase());
        return new LettuceConnectionFactory(config);
    }

    @Bean(name = "redisTemplate")
    public RedisTemplate<String, Object> redisTemplate(RedisConnectionFactory factory) {
        RedisTemplate<String, Object> template = new RedisTemplate<>();
        template.setConnectionFactory(factory);
        configureSerialization(template);
        return template;
    }

    /**
     * Key/HashKey：String（可读，线上排查靠它）。
     * Value/HashValue：JSON + 多态 NON_FINAL + 白名单——缺一不可：
     *   只开 NON_FINAL 不限白名单 = 任意 @class 触发 gadget chain（反序列化 RCE）；
     *   只白名单不开 NON_FINAL = 类型信息丢失，多态还原失效。
     * 独立 JsonMapper：多态配置污染全局实例会波及 Web 层 API 序列化。
     */
    private void configureSerialization(RedisTemplate<?, ?> template) {
        StringRedisSerializer stringSerializer = new StringRedisSerializer();
        template.setKeySerializer(stringSerializer);
        template.setHashKeySerializer(stringSerializer);

        // Jackson 3（Boot 4 默认，tools.jackson.*）：java.time / Optional 已内建，无需注册模块。
        // Builder 具体 API 以 Jackson 3 javadoc 为准。
        PolymorphicTypeValidator validator = BasicPolymorphicTypeValidator.builder()
                .allowIfSubType("com.example.")                 // 本项目包前缀
                .allowIfSubType("java.util.")
                .allowIfSubType("java.lang.")
                .allowIfSubType("java.time.")
                .allowIfSubType("java.math.")
                .build();
        JsonMapper jsonMapper = JsonMapper.builder()
                .activateDefaultTyping(validator, ObjectMapper.DefaultTyping.NON_FINAL,
                        JsonTypeInfo.As.PROPERTY)
                .build();

        // Spring Data Redis 4.x（Boot 4）序列化器收 Jackson 3 ObjectMapper；
        // 旧名对照：4.0 早期为 GenericJackson3JsonRedisSerializer，Boot 3 / Jackson 2 为 GenericJackson2JsonRedisSerializer。
        GenericJacksonJsonRedisSerializer serializer =
                new GenericJacksonJsonRedisSerializer(jsonMapper);
        template.setValueSerializer(serializer);
        template.setHashValueSerializer(serializer);
    }
}
```

```java
@Data
@ConfigurationProperties(prefix = "nexusops.redis")   // 独立于 lock 的 nexusops.lock.redis.*
public class RedisConfigProperties {
    private String host;
    private int port = 6379;
    private String userName = "default";
    private String password = "";
    private int database = 0;
}
```

## key 拼接工具 + 统一入口

```java
public final class RedisUtils {
    private RedisUtils() {}

    /** namespace:key——调用方不手拼前缀；共享实例时 namespace 已含服务前缀段。 */
    public static String buildKey(String namespace, String key) {
        Objects.requireNonNull(namespace, "namespace cannot be null");
        Objects.requireNonNull(key, "key cannot be null");
        return namespace + ":" + key;
    }
}
```

```java
/** 操作接口：业务侧只认接口（单测可 mock，换实现不动业务）。 */
public interface RedisCacheOperations {
    <T> void set(String namespace, String key, T value);
    <T> void setWithExpire(String namespace, String key, T value, long timeout, TimeUnit unit);
    <T> T get(String namespace, String key);
    Boolean delete(String namespace, String key);
    Boolean exists(String namespace, String key);
    Boolean expire(String namespace, String key, long timeout, TimeUnit unit);
    // Set/List 等结构按需补
}

/** RedisTemplate 薄封装：只委托 + 统一拼 key，不持业务逻辑。 */
@RequiredArgsConstructor
public class RedisClient implements RedisCacheOperations {

    protected final RedisTemplate<String, Object> redisTemplate;

    @Override
    public <T> void setWithExpire(String namespace, String key, T value, long timeout, TimeUnit unit) {
        redisTemplate.opsForValue().set(RedisUtils.buildKey(namespace, key), value, timeout, unit);
    }

    @Override
    @SuppressWarnings("unchecked")
    public <T> T get(String namespace, String key) {
        return (T) redisTemplate.opsForValue().get(RedisUtils.buildKey(namespace, key));
        // 读取类型与写入类型必须一致，否则 ClassCastException——RedisTemplate 泛型设计的固有约束
    }
}
```

## read-through + 正/负缓存模板

```java
@Component
@RequiredArgsConstructor
public class XxxCacheReader {

    private static final String NAMESPACE = "xxx:detail";   // 共享实例再加服务前缀段
    private static final long POSITIVE_TTL_MINUTES = 30L;   // 正缓存：按业务容忍度
    private static final long NEGATIVE_TTL_MINUTES = 5L;    // 负缓存：故意更短，便于自愈
    private static final String NEGATIVE_MARKER = "";       // 空串 = 已查过、无记录

    private final RedisCacheOperations cache;
    private final XxxRepository repository;

    public XxxDetailVo resolve(Long id) {
        String key = String.valueOf(id);
        Object cached = cache.get(NAMESPACE, key);
        if (cached != null) {
            return NEGATIVE_MARKER.equals(cached) ? null : (XxxDetailVo) cached;  // 负标记不回源
        }
        XxxDetailVo fromDb = repository.findDetail(id);
        if (fromDb == null) {
            cache.setWithExpire(NAMESPACE, key, NEGATIVE_MARKER, NEGATIVE_TTL_MINUTES, TimeUnit.MINUTES);
            return null;
        }
        cache.setWithExpire(NAMESPACE, key, fromDb, jitteredTtl(), TimeUnit.MINUTES);
        return fromDb;
    }

    /** TTL 抖动防雪崩：批量 key 同秒过期会齐打 DB。 */
    private long jitteredTtl() {
        return POSITIVE_TTL_MINUTES + ThreadLocalRandom.current().nextLong(POSITIVE_TTL_MINUTES / 5);
    }
}
```

写路径（cache-aside）：

```java
@Transactional
public void updateXxx(Long id, XxxUpdateCmd cmd) {
    repository.update(id, cmd);        // ① 先更 DB
    cache.delete(NAMESPACE, String.valueOf(id));   // ② 再删缓存（下次读自然回源）
    // 删除失败的兜底是短 TTL 本身；一致性敏感场景叠加延迟双删/binlog 订阅，不自研复杂方案
}
```

热点 key 防击穿（回源加锁互斥，锁语义见 java-concurrency-guard）：

```java
@DistributedLock(key = "'rebuild:xxx:' + #id")
public XxxDetailVo rebuildCache(Long id) {           // 单飞回源：拿锁的回源回填，其余等后重读
    XxxDetailVo fromDb = repository.findDetail(id);
    cache.setWithExpire(NAMESPACE, String.valueOf(id),
            fromDb != null ? fromDb : NEGATIVE_MARKER, jitteredTtl(), TimeUnit.MINUTES);
    return fromDb;
}
```

## Lua 脚本（原子复合操作）

```java
/** 原子复合操作（判断+写+过期/计数）走 Lua，禁应用层多步拼（并发窗口 + 多次 RTT）。 */
@Component
public class RedisScriptExecutor {

    private final RedisTemplate<String, Object> redisTemplate;
    private final RedisScript<Long> counterScript = RedisScript.of(
            "local c = redis.call('INCR', KEYS[1]) " +
            "if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end " +
            "return c", Long.class);

    public Long incrWithTtl(String key, int ttlSeconds) {
        return redisTemplate.execute(counterScript, List.of(key), String.valueOf(ttlSeconds));
    }
}
```

## 踩坑与正反例

序列化：

- 反例：用 `JdkSerializationRedisSerializer` 存 value。后果：二进制不可读、跨语言不兼容、反序列化 gadget chain 可 RCE。正例：key 用 `StringRedisSerializer`，value 用 JSON（`GenericJacksonJsonRedisSerializer`）。
- 反例：只开 `DefaultTyping.NON_FINAL` 不配白名单，或只配白名单不开 NON_FINAL。后果：前者任意 `@class` 触发 gadget chain（RCE），后者类型信息丢失、`Set` 还原不回 `HashSet`。正例：NON_FINAL 加 `PolymorphicTypeValidator` 白名单两者齐全。
- 反例：缓存复用 Web 层全局 `ObjectMapper`。后果：多态配置写入 `@class` 污染 API 响应序列化。正例：缓存用独立的 `JsonMapper.builder().activateDefaultTyping(...)` 实例。

一致性：

- 反例：先删缓存再更新 DB。后果：并发窗口里另一个请求回源读到旧值并回填，脏缓存长期滞留。正例：先更新 DB 再删缓存，删失败靠短 TTL 兜底。
- 反例：更新 DB 后不删缓存、只等 TTL 过期。后果：用户改完仍看到旧值。正例：更新类操作顺手删相关缓存。

TTL 与穿透：

- 反例：写缓存不带 TTL，或负缓存 TTL 和正缓存一样长。后果：内存打爆；实体重建后长时间按「查无」返回。正例：正负缓存分离，负缓存短 TTL（如 5 分钟）。
- 反例：集合回源为空时返回 null 并缓存 null。后果：和负缓存标记混用，判断逻辑必乱。正例：空集合按正缓存语义缓存空集合，null 只作负缓存标记。

防击穿：

- 反例：所有 key 回源都加分布式锁。后果：非热点 key 白付锁开销，QPS 高时锁竞争反成瓶颈。正例：只对热点 key 回源加锁，其余直接回源。
