# MyBatis-Plus 在 DDD infra 层落地

> 何时读：写或 review infra 层 DAO、搭 repo 四件套、生成代码验收时。与架构无关的 MP 能力（审计填充、JSON 列、全局装配、分页基础设施、版本迁移）见 `java:mybatis`。
> 关联：枚举 code 边界转换见 `java:java-coding-style` 的 `references/enum-design.md`。

## repo 四件套结构

infra 层每个聚合一个 `repo/` 包，含四件套：

```
<aggregate>/repo/
├── po/XxxPo.java                 持久化对象（@TableName 对应表）
├── mapper/XxxMapper.java         extends BaseMapper<XxxPo>
├── service/
│   ├── XxxService.java           extends IService<XxxPo>（MyBatis-Plus 高阶 CRUD 接口）
│   └── impl/XxxServiceImpl.java  extends ServiceImpl<XxxMapper, XxxPo>
└── repository/XxxRepositoryImpl.java  @Repository，注入 XxxService 查库，对外暴露领域 Entity
```

> 验收看继承链与注入面，不看文件存在。四个文件都在，但出现下面任一情况都算四件套缺失（空心四件套）：
> `XxxMapper` 未继承 `BaseMapper`、`XxxService` 未继承 `IService`、`XxxServiceImpl` 未继承 `ServiceImpl`、RepositoryImpl 注入的是 Mapper。
> 生成后逐个 grep `extends` 与构造器注入类型确认。

> Repository 接口（`XxxRepository`）定义在 domain 层（依赖倒置：domain 定义「要什么数据」，infra 实现「怎么拿」），RepositoryImpl 在 infra 实现它。
> 因此 Maven 多模块下是 infra 模块依赖 domain 模块；domain 依赖 infra 会与 implements 成环编译不过。两个方向的正误对照见 [`module-dependency.md`](module-dependency.md)。

## 核心原则：RepositoryImpl 用 IService 查库，不直接用 Mapper

- RepositoryImpl 注入 `XxxService`（IService），用高阶方法查库。
- Mapper 只被 ServiceImpl 持有，对 RepositoryImpl 不可见。

### 范例

Service 接口加实现（薄，几乎空体，只为了让 RepositoryImpl 用上 IService）：

```java
public interface XxxService extends IService<XxxPo> {
}

@Service
public class XxxServiceImpl extends ServiceImpl<XxxMapper, XxxPo> implements XxxService {
}
```

> import 版本差异（3.5.17 起，真陷阱）：`IService`、`ServiceImpl` 的包路径变更。
> 3.5.16 及更早为 `com.baomidou.mybatisplus.extension.service.IService` 与 `...extension.service.impl.ServiceImpl`。
> 3.5.17 起（含 3.5.18）为 `com.baomidou.mybatisplus.spring.service.IService` 与 `...spring.service.impl.ServiceImpl`，类移入 `mybatis-plus-spring` 模块，旧包无兼容类。

> 升级 MP 后 import 必须同步改，否则编译失败；依赖无需新增，starter 经 `mybatis-plus` 传递依赖 `mybatis-plus-spring`。

RepositoryImpl（注入 IService，不是 Mapper）：

```java
@Repository
@RequiredArgsConstructor
public class XxxRepositoryImpl implements XxxRepository {

    private final XxxService xxxService;           // 注入 IService，不是 XxxMapper
    private final XxxPoEntityConverter converter;  // Po ↔ Entity 转换

    @Override
    public XxxEntity save(XxxEntity entity) {
        XxxPo po = converter.entity2Po(entity);
        xxxService.save(po);
        return converter.po2Entity(xxxService.getById(po.getId()));
    }

    @Override
    public boolean existsByName(String name, Long scopeId) {
        return xxxService.exists(
                Wrappers.<XxxPo>lambdaQuery()
                        .eq(XxxPo::getName, name)
                        .eq(XxxPo::getScopeId, scopeId));
    }

    @Override
    public List<XxxEntity> list(String keyword) {
        return xxxService.list(
                        Wrappers.<XxxPo>lambdaQuery()
                                .like(StringUtils.isNotBlank(keyword), XxxPo::getName, keyword)
                                .orderByAsc(XxxPo::getSortOrder))
                .stream().map(converter::po2Entity).collect(Collectors.toList());
    }

    @Override
    public void delete(List<Long> idList) {
        if (CollectionUtils.isEmpty(idList)) {
            throw new BizException("删除失败，参数ID列表不能为空");
        }
        xxxService.removeByIds(idList);
    }
}
```

## Po ↔ Entity 转换

- Po（持久化对象，对应表）与 domain Entity 分离：RepositoryImpl 经 Converter（`XxxPoEntityConverter`）转换，对外暴露 Entity。
- 后缀统一 `Po`（`TaskPo`、`TestPlanPo`），不写 `PO`（家族约定，全仓一致）。
- 禁 Po 漏到 domain、biz、web 层：Po 是 infra 实现细节，不外泄。
- Converter 默认 MapStruct（`@Mapper(componentModel = "spring")`，特殊加工写 default 方法）。
  - 不因「字段少」「有 JSON 解析」退回 `@Component` 加手写 setter。
  - 手写 Converter 仅在 MapStruct 无法表达时例外，且必须在类 Javadoc 写明原因。
  - 枚举字段走 code 边界转换，见 `java:java-coding-style` 的 `references/enum-design.md`。

## 跨表联查（JOIN）归层

- JOIN 是 Mapper 唯一例外：Wrapper 无法表达 JOIN，联查 SQL 放 Mapper（`@Select` 注解或 XML，只读侧、单聚合内）。
- 返回单表 PO：JOIN 只做过滤、去重、排序，不跨表拼新结构。
- 调用链仍收口：IService 声明方法加 ServiceImpl 透传 `baseMapper`，RepositoryImpl 依旧只注入 IService。
- 多表查询的契约在 domain（Repository 接口方法），SQL 本体是技术实现只能落 infra（归层决策树：读 DB 归 infra）。

## LambdaQueryWrapper 要点

- 条件式传参：`.eq(condition, field, val)`，condition 为 false 时自动跳过，避免手写 if。
  - 如 `.like(StringUtils.isNotBlank(kw), XxxPo::getName, kw)`。
- orderBy 与 count、exists 分离（PG 真陷阱）：count、exists 复用带 orderBy 的 wrapper，PostgreSQL 严格模式报「column must appear in GROUP BY」。
  - 公共的 `buildQueryWrapper` 只拼 WHERE，排序由调用方追加。
- select 优化：exists、count 只查 id 列（`.select(XxxPo::getId)`），少传数据。

## 反模式

- 禁 RepositoryImpl 手写 SQL 字符串、拼 JDBC：走 wrapper 或 IService。
- 禁一个 RepositoryImpl 操作多个聚合的 Po：一聚合一 repo 四件套。

## 验证清单

- [ ] repo 四件套继承链完整，非空心。
- [ ] 一聚合一 repo，无跨聚合 RepositoryImpl。
