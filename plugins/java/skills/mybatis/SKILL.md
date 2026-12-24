---
name: mybatis
description: "当用户写 MyBatis-Plus DAO、Mapper/Service、分页、审计字段、乐观锁、软删除、JSON 列，或升级 MP 版本时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# MyBatis / MyBatis-Plus DAO 层纪律

## 前置：DAO 基础设施由项目自建

DAO 层依赖一组通用能力：分页对象、分页工具、审计字段填充（MP `MetaObjectHandler` 的实现）、JSON 扩展列 `TypeHandler`。这些是项目自带的 DAO 层基础设施，由项目自己实现，不依赖任何外部 base 包。新项目照本 skill 的 references 模板落地；写 DAO 前先确认项目已经具备这些能力，缺哪个按对应 reference 补齐，再统一复用。禁退回手写分页、手填审计字段、手拼 JSON。

> 项目形态会影响这些类放哪。ddd 多模块分层项目里，分页对象这类 domain 签名要用的类放公共基础模块（团队 base 库已有 common、core jar 就优先用，没有就自建 `<app>-common`），不能沉在 infra 本地；简单 CRUD 单体项目，项目内自建即可。「不依赖外部 base 包」指不引第三方或外部团队封装的 DAO 基建包，类本体始终是项目侧实现。

## 依赖与版本

- 用 `mybatis-plus-spring-boot4-starter`（Boot 4）。Boot 3 存量项目用 `-spring-boot3-starter`，两者不通用，boot3 starter 在 Boot 4 下不装配。
- 引 `mybatis-plus-jsqlparser`。新版 MP 把 JSqlParser 拆了包，分页插件依赖它改写 SQL；不引则分页和插件报找不到类。
- MP 升级注意 import 迁移：3.5.17 起 `IService`、`ServiceImpl` 包路径变更，旧包无兼容类，不改编译失败。完整对照与迁移步骤见 [`references/config.md`](references/config.md)。

## Mapper 与 Service 的使用纪律

- 自定义、批量方法放在 ServiceImpl 里，Mapper 不写 Wrapper 能表达的 SQL。bulk UPDATE 用 `baseMapper.update(null, wrapper)` 拿受影响行数；带归属隔离的逻辑删除用 `baseMapper.delete(wrapper)`；幂等检查用 `baseMapper.exists(wrapper)`。
- JOIN 是 Mapper 的唯一例外。Wrapper 表达不了 JOIN，联查 SQL 放 Mapper（`@Select` 注解或 XML）。联查只做过滤、去重、排序，返回单表 PO。
- 条件 wrapper 只拼 WHERE。
- orderBy 只在返回行的 page、list 调用处按需追加。count、exists 复用带 ORDER BY 的 wrapper，在 PostgreSQL 严格模式下报错；MySQL 宽容，只在 PG 炸。

## 分页标准流

infra 层三步走：参数归一化（null 和非法值转默认、pageSize 上限钳制）→ `IService.page(page, wrapper)` 查询（分页插件自动改写 LIMIT + COUNT）→ 转统一分页对象并保留分页元信息。

- 分页对象是五元组（页码、页大小、总数、总页数、数据列表），总页数在构造时自动算，不手填。
- 带 mapper 的重载直接完成 `Page<Po>` 到分页对象（Entity）的转换。
- 参数归一化收口在分页工具里，Repository 不再各自判断。
- 五元组结构、分页工具与分层分页流的完整模板见 [`references/pagination.md`](references/pagination.md)。

## 审计字段、乐观锁与软删除

- `MetaObjectHandler` 统一自动填充审计字段：insert 填审计全套加 deleted、recordVer 初值，update 只填 update 侧；业务代码不手动 set。字段清单与实现见 [`references/audit-and-lock.md`](references/audit-and-lock.md)。
- PO 上用 `@TableField(fill = FieldFill.INSERT / INSERT_UPDATE)` 标填充时机；乐观锁 `@Version`、软删除 `@TableLogic`；fill 字段名必须与处理器 strictFill 声明一一对应，否则静默不生效。
- 只增、只改少量字段的表可豁免 update 侧与 version 字段，删减时 PO 注释说明原因。
- 乐观锁与分页在 MP 配置类装配插件链：乐观锁在前、分页最后，分页插件显式 DbType。装配见 [`references/config.md`](references/config.md)。

## JSON 扩展列

- Map 扩展属性（`Map<String,Object>`）用自定义 TypeHandler（`BaseTypeHandler<Map<String,Object>>`）：写 Map 转 JSON 字符串，读 JSON 转 Map。null 语义按空 Map、null 转 NULL，读 null 和空白转 null。PO 上标 `@TableField(typeHandler = ...)`。
- 结构化 JSON 列用 `JacksonTypeHandler`。
- 有一个高频坑：读取要生效，PO 必须标 `@TableName(value=..., autoResultMap = true)`。缺了它，select 不走 `@TableField(typeHandler=...)`。

模板见 [`references/json-fields.md`](references/json-fields.md)。

## 全局装配

MP 配置类装配两个 Bean：`MetaObjectHandler` 负责审计自动填充；`MybatisPlusInterceptor` 负责乐观锁加分页，乐观锁在前、分页最后，分页插件显式 `DbType.POSTGRE_SQL`。

模板见 [`references/config.md`](references/config.md)。

## DAO 单测

- 分页工具是纯逻辑，单测不起 Spring 容器，期望值独立计算，用 `@Nested` 加中文 `@DisplayName` 分组。
- 审计填充器测试需注册 TableInfo，TypeHandler 测试 mock JDBC 三件套，当前用户经安全上下文注入。具体套路与正反例见 [`references/dao-tests.md`](references/dao-tests.md)。

## 反模式

| 反例 | 正例 |
| --- | --- |
| 手写分页组装、手填审计字段、手拼 JSON | 复用项目自建的分页工具、审计填充、TypeHandler |
| count、exists 复用带 ORDER BY 的 wrapper | orderBy 只在返回行查询处追加（PostgreSQL 严格模式） |
| `@TableField(typeHandler)` 忘配 autoResultMap | select 走 typeHandler 的前提 |
| 引外部 base 包的 DAO 类（分页对象、分页工具、审计填充） | 项目自建，本 skill 模板落地 |
| 业务代码手动 set 审计字段 | MetaObjectHandler 统一填充 |
| MP 升级后不改 import | 包路径迁移见「依赖与版本」，旧包无兼容类 |

## 验证清单

- [ ] DAO 基础设施（分页对象、分页工具、审计字段填充、TypeHandler）项目自建，未引外部 base 包。
- [ ] PO fill 注解字段与 MetaObjectHandler strictFill 声明一一对应。
- [ ] JSON 列 PO 已配 `@TableName(autoResultMap = true)`。
- [ ] 插件链：乐观锁在前、分页最后，分页显式 DbType。
