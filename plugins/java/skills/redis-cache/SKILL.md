---
name: redis-cache
description: "当用户加缓存、设计缓存 key、设 TTL、处理缓存穿透击穿雪崩、调缓存与数据库一致性，或配 RedisTemplate 序列化时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# Redis 缓存使用规范

> 项目已有 Redis 封装（Grep `RedisTemplate`、`StringRedisTemplate` 或自建 client）就复用；没有就按 [`references/redis-cache-templates.md`](references/redis-cache-templates.md) 自建。序列化配置、统一入口、read-through、cache-aside、Lua 与正反例都在该 reference；Boot 3、Jackson 2 存量项目见 [`references/redis-cache-legacy.md`](references/redis-cache-legacy.md)。

> 防护类用法（锁、幂等、限流）不在本 skill 范围。

## key 设计

- 一律 `namespace:key`，namespace 用业务域单词，key 带业务主键维度，禁裸 key；多服务共享实例再叠服务前缀。
- key 用 String 序列化（`redis-cli` 可辨），禁二进制或 JSON；禁在 value 塞 key 可推导的冗余；禁 `KEYS`（O(N) 阻塞），枚举用 SCAN。

## TTL 纪律

- 写缓存必须带 TTL，禁永不过期；常量类也给长 TTL 加注释。
- TTL 加正负 10% 到 20% 抖动防雪崩。
- 正负缓存分离：负缓存（查无标记）TTL 故意更短，命中负标记不回源。

## 读：read-through 回源

- 回源逻辑收敛在一处，禁各 Service 各写「查缓存、回源、回填」，口径不一致是脏缓存之源。
- 热点 key 回源前加分布式锁防击穿（短持有加 watchdog），非热点不加锁。

## 写：cache-aside 一致性

- 先更新 DB 再删缓存，禁先删后更；删除失败的兜底是短 TTL；一致性敏感再叠延迟双删或 binlog 订阅，不自研复杂方案。

## 序列化红线

- Key、HashKey 用 String 序列化；Value、HashValue 用 JSON（`GenericJacksonJsonRedisSerializer`），禁 JDK 原生序列化。
- 多态反序列化必须配 `PolymorphicTypeValidator` 白名单，NON_FINAL 与白名单缺一不可，缺一即 RCE 或还原失效。
- 缓存用独立 ObjectMapper，禁复用 Web 层全局实例。

## 连接与并存

- 缓存走 Lettuce（`RedisTemplate`），锁与幂等走 Redisson，各连各的连接池，可指向同一实例；配置前缀分开，依赖互不引入。

## 封装与降级

- 统一经项目封装的缓存客户端与操作接口，禁业务代码散用裸 `RedisTemplate`。
- 原子复合操作走 Lua，不在应用层分多步。
- 什么不进缓存：大 value、秒级高频变、强一致数据、敏感字段裸值。
- 集合回源为空缓存空集合（正缓存语义），null 留给负缓存标记。
- Redis 不可用时读失败回源 DB、记 WARN，缓存是增强不是依赖。

实现模板与正反例见 [`references/redis-cache-templates.md`](references/redis-cache-templates.md)。

## 验证清单

- [ ] 多态 NON_FINAL 配了 `PolymorphicTypeValidator` 白名单，缓存用独立 ObjectMapper。
- [ ] 写路径先更 DB 后删缓存，删除失败有短 TTL 兜底，用户可感知的更新顺手删了缓存。
- [ ] 「查无」走负缓存（短 TTL 标记），穿透刷库打不到 DB。
- [ ] TTL 带随机抖动。
- [ ] Redis 不可用时读链路回源降级，不整体打挂。
