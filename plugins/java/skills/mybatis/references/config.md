# MyBatis-Plus 全局装配

## 依赖

```xml
<dependency>
    <groupId>com.baomidou</groupId>
    <artifactId>mybatis-plus-spring-boot4-starter</artifactId>
</dependency>
<dependency>
    <groupId>com.baomidou</groupId>
    <artifactId>mybatis-plus-jsqlparser</artifactId>
</dependency>
```

- Spring Boot 4 用 `-spring-boot4-starter`；Boot 3 项目用 `-spring-boot3-starter`。
  - 两者不通用：boot3 starter 在 Boot 4 下不装配。
- 新版 MP 将 JSqlParser 拆包：分页插件依赖 JSqlParser 做 SQL 改写，需单独引入 `mybatis-plus-jsqlparser`。
  - 不引入则分页、插件报找不到类。

## MybatisPlusConfig

```java
@Configuration
public class MybatisPlusConfig {

    /** 审计字段自动填充处理器，MP 在 insert/update 时回调 */
    @Bean
    public MybatisPlusMetaObjectHandler mybatisPlusMetaObjectHandler() {
        return new MybatisPlusMetaObjectHandler();
    }

    /** 乐观锁 + 分页插件链：乐观锁在前、分页最后 */
    @Bean
    public MybatisPlusInterceptor mybatisPlusInterceptor() {
        MybatisPlusInterceptor interceptor = new MybatisPlusInterceptor();
        // 如果配置多个插件, 切记分页最后添加
        interceptor.addInnerInterceptor(new OptimisticLockerInnerInterceptor());
        interceptor.addInnerInterceptor(new PaginationInnerInterceptor(DbType.POSTGRE_SQL));
        return interceptor;
    }
}
```

### 插件链顺序

乐观锁在前、分页最后。

### DbType 显式声明

分页插件显式传方言（`DbType.POSTGRE_SQL`）；PostgreSQL 项目必须显式声明。

### MetaObjectHandler 注册

审计填充器（见 [audit-and-lock.md](audit-and-lock.md)）注册为 Bean，MP 在 insert/update 时回调执行 strictInsertFill/strictUpdateFill。

## 装配即生效的前提

| 能力 | 前提 | 生效表现 |
| --- | --- | --- |
| 分页 | 分页插件 + `PaginationInnerInterceptor` | `IService.page(Page, Wrapper)` 自动改写 LIMIT + COUNT |
| 乐观锁 | `@Version` 字段 + `OptimisticLockerInnerInterceptor` | updateById/update 自动加 `AND record_ver = ?`，成功自增 |
| 审计填充 | PO `@TableField(fill=...)` + MetaObjectHandler 字段名一一对应 | insert/update 自动回填审计列 |

## 验证清单

- [ ] `mybatis-plus-jsqlparser` 已单独引入（缺了分页报找不到类）。
- [ ] 插件链乐观锁在前、分页最后，分页显式传 DbType（PostgreSQL）。

## MP 版本 import 迁移

- 3.5.16 及更早：`IService`、`ServiceImpl` 在 `com.baomidou.mybatisplus.extension.service.*`。
- 3.5.17 起（含 3.5.18）：移到 `com.baomidou.mybatisplus.spring.service.*`，类进了 `mybatis-plus-spring` 模块，旧包无兼容类。
- 升级后 import 必须同步改，否则编译失败。依赖不用新增，starter 经 `mybatis-plus` 已传递依赖 `mybatis-plus-spring`。

## 踩坑与正反例

- 反例：分页插件不显式传 `DbType`，依赖自动探测。后果：PostgreSQL 等数据库探测失败或改写错误。正例：分页插件显式 `new PaginationInnerInterceptor(DbType.POSTGRE_SQL)`。
- 反例：插件链先加分页、后加乐观锁。后果：分页须最后，顺序错会让 LIMIT/COUNT 与版本条件改写异常。正例：乐观锁在前、分页最后。
- 反例：漏引 `mybatis-plus-jsqlparser`。后果：分页插件依赖 JSqlParser 改写 SQL，运行期报找不到类。正例：单独引入 `mybatis-plus-jsqlparser`。
