# Redis 缓存 × Boot 3 / Jackson 2 历史写法对照

> 仅维护 Boot 3 / Jackson 2 存量项目时读；新项目与升级一律按基线（Boot 4 / Jackson 3）。两代差异的根因是 Jackson 3 换代（`tools.jackson` 命名空间、mapper 不可变、java.time / Optional 内建），不是 Redis 侧变化。

## 双代对照

| 项 | 基线（Boot 4 / Jackson 3） | 存量（Boot 3 / Jackson 2） |
| --- | --- | --- |
| Value 序列化器 | `GenericJacksonJsonRedisSerializer`（收 Jackson 3 `ObjectMapper`） | `GenericJackson2JsonRedisSerializer`（收 Jackson 2 `ObjectMapper`） |
| mapper 构建 | `JsonMapper.builder()...build()`（不可变） | `new ObjectMapper()` 后逐项 set（可变实例） |
| java.time / Optional | 内建，无需注册模块 | 手动注册 `JavaTimeModule`（项目统一格式）+ `Jdk8Module` |
| 多态白名单配置 | `JsonMapper.builder().activateDefaultTyping(...)` | `objectMapper.activateDefaultTyping(...)` 直接调 |
| 非 web 库 Jackson 定制器 | `JsonMapperBuilderCustomizer` | `Jackson2ObjectMapperBuilderCustomizer` |

安全口径两代完全一致：多态 NON_FINAL + `PolymorphicTypeValidator` 白名单缺一不可（RCE 防线）。

## 存量模板段（Jackson 2 形态，仅 Boot 3 项目对照用）

```java
private void configureSerialization(RedisTemplate<?, ?> template) {
    StringRedisSerializer stringSerializer = new StringRedisSerializer();
    template.setKeySerializer(stringSerializer);
    template.setHashKeySerializer(stringSerializer);

    ObjectMapper objectMapper = new ObjectMapper();
    objectMapper.registerModule(javaTimeModule());          // 项目统一时间格式
    objectMapper.registerModule(new Jdk8Module());          // Optional 等

    PolymorphicTypeValidator validator = BasicPolymorphicTypeValidator.builder()
            .allowIfSubType("com.example.")                 // 本项目包前缀
            .allowIfSubType("java.util.")
            .allowIfSubType("java.lang.")
            .allowIfSubType("java.time.")
            .allowIfSubType("java.math.")
            .build();
    objectMapper.activateDefaultTyping(validator, ObjectMapper.DefaultTyping.NON_FINAL,
            JsonTypeInfo.As.PROPERTY);

    GenericJackson2JsonRedisSerializer serializer =
            new GenericJackson2JsonRedisSerializer(objectMapper);
    template.setValueSerializer(serializer);
    template.setHashValueSerializer(serializer);
}
```

## 升级到 Boot 4 时的迁移点

- 序列化器类名换 `GenericJacksonJsonRedisSerializer`，构造参数换 `JsonMapper`（builder 构建后传入）。
- 删掉 JavaTimeModule / Jdk8Module 注册（Jackson 3 内建），项目统一时间格式的注解与配置按 Jackson 3 javadoc 复核。
- 多态白名单配置原样搬进 `JsonMapper.builder().activateDefaultTyping(...)`，白名单范围不变。
- 升级后灰度验证：老缓存值反序列化（`@class` 类型信息格式）与 API 序列化行为差异各跑一轮回归。
