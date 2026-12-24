# MapStruct 对象映射规范

## web Converter 与 infra Converter 两类

Converter 放在它服务的那层边界上，分两类：

| 场景 | Converter 位置 | 转换方向 | 典型类 |
| --- | --- | --- | --- |
| web 层 | `<module>-web/.../converter/` | domain Entity 与 Vo（Request、Response）互转 | `XxxVoEntityConverter`，Entity 转 Vo |
| infra 层 | `<module>-infrastructure/.../converter/` | domain Entity 与 Po（持久化对象）互转 | `XxxPoEntityConverter`，Entity 与 Po 互转 |

- web Converter 放 web 层，Po Converter 放 infra 层，跟着边界走。
- domain 内部的 Entity 与 Entity 之间直接传引用，不经 MapStruct，只有跨层才转换。
- `@Mapper(componentModel = "spring")` 统一加上，漏了拿不到 bean。

## 基础映射与手写场景

- 同名同类型字段自动映射，不用写 `@Mapping`。
- `List<X>` 转 `List<Y>` 也自动，禁手写循环。
- 派生字段（target 在 source 里没有对应）用 expression 手写，类名写全限定，避免 import 歧义。
- 字段名不一致时用 `@Mapping(source=, target=)`，可以叠多个。

## enum 与 Integer：ordinal 陷阱

这是最高频的坑。MapStruct 对 `enum → Integer` 默认调 `ordinal()`（按声明顺序从 0 起），不是自定义的 `getCode()`。不写 expression 就静默用 ordinal，编译期不报错，运行时数据才错：Vo 返回 ordinal、DB 存 code，前端展示错乱，很难排查。

- 出参方向（domain 转 Vo、Entity 转 Po）必须显式写 expression，用三元判空防止 source 字段为 null 时 NPE：

```java
@Mapping(target = "status",
         expression = "java(source.getStatus() != null ? source.getStatus().getCode() : null)")
```

- 入参方向（Integer 转 enum），MapStruct 不会自动调 `fromCode`，用 default method（见「enum 与 code 的转换：用 default method」）或 expression 手写。
- 编译通过不等于映射正确。到 `target/.../generated-sources/` 下看 `XxxConverterImpl.java`，里面应该是 `xxx.getCode()` 而不是 `xxx.ordinal()`。

## enum 与 code 的转换：用 default method

推荐用 default method 承接双向转换：

```java
@Mapper(componentModel = "spring")
public interface XxxPoEntityConverter {

    XxxPo entity2Po(XxxEntity entity);
    XxxEntity po2Entity(XxxPo po);

    /** DB 作用域 code → 枚举 */
    default XxxScope toScope(Integer code) {
        return code == null ? null : XxxScope.fromCode(code);
    }

    /** 枚举 → DB 作用域 code */
    default Integer toScopeCode(XxxScope scope) {
        return scope == null ? null : scope.getCode();
    }
}
```

- 方法签名匹配（`Integer → 枚举`、`枚举 → Integer`）就会自动调 default method，不依赖默认 ordinal。
- 字段多时，比逐个写 expression 更好维护。
- `fromCode` 的 null 语义由调用方定：查询入参 null 表示不过滤，DB 解析 null 表示兜底默认值。

## ecj 病桩排查

报 `required a bean of type 'XxxConverter' that could not be found`，而且源码、生成的 `.java`、target 里的 `.class` 看着都正常时，先查 ecj 病桩，再怀疑 ComponentScan 或 MapperScan。用 `javap -v` 查三个标记，clean compile 重新生成。

MapStruct 语境的增量：

- 病桩常落在 `XxxConverterImpl`，也就是 mapstruct-processor 生成的类被 ecj 抢先产出了坏桩。
- IDE 的 jdt.ls 有竞态：VSCode、Trae 的 Red Hat Java 扩展用 ecj 增量编译，clean 删掉 target 后立即写入病桩 class。
- 反复坏桩时，构建期间暂停 jdt.ls（`kill -STOP` 进程，build 完 `kill -CONT` 恢复），或者纯命令行构建。

## 验证清单

- [ ] Converter 放边界层（web 放 web，Po 放 infra）。
- [ ] domain 内不经 MapStruct，只跨层转换。
- [ ] `@Mapper(componentModel = "spring")`。
- [ ] `enum → Integer` 出参 expression 用 getCode，入参用 default method（fromCode）。
- [ ] 已查生成代码验证是 getCode 非 ordinal。
- [ ] `List<X> → List<Y>` 用自动映射，未手写循环。
- [ ] bean 找不到（源码正常）先查 ecj 病桩（javap 三标记），未直接怀疑 ComponentScan。
