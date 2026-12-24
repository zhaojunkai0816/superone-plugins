# Lombok 注解规范

## 核心纪律与团队裁定

- 判定口诀：手写代码里出现三个以上 `getXxx` / `setXxx`、或一个构造器列了全字段、或一个 `equals` 比字段数还长，就停下换 Lombok。
- 依赖注入规定写法：用 `@RequiredArgsConstructor` 构造器注入，只 final 和 `@NonNull` 字段进构造。单构造器时 Spring 自动注入，不用写 `@Autowired`，多构造器才在主构造器标。注入禁用 `@AllArgsConstructor`（坑四）。框架不支持构造注入的组件（Servlet Filter、Listener、Quartz Job、`@Configurable`）是例外，字段注入须就地注释原因。
- 日志字段一律 `@Slf4j`，禁手写 `LoggerFactory.getLogger`。
- 对象映射用 MapStruct，不用 Lombok 做转换。
- 纯静态工具类用 `@UtilityClass`。

## 按场景选注解

| 场景 | 选型 | 要点 |
| --- | --- | --- |
| 不可变数据载体（Java 21+，wire、DTO、值快照） | record 优先 | Lombok 不用上 |
| 可变 DTO、VO、领域 Entity（纯 Java、无 ORM 懒加载） | `@Data` | 不想全暴露 setter 时用 `@Getter` 加字段级 `@Setter`；Hibernate `@Entity` 禁 `@Data`（坑二） |
| 不可变值对象、查询结果快照（record 表达不了时） | `@Value` | 等价于 `@Builder` 加全 final |
| 字段多、可选字段多、构造意图清晰 | `@Builder` | 必配 `@NoArgsConstructor` 和 `@AllArgsConstructor`（坑一）；`@Builder.Default` 不生效于无参构造路径（坑六） |

### record 判定：Java 21+ 项目先过这一道

不可变数据载体先想 record，再想 `@Value` 和 `@Data`。Lombok 只处理 record 表达不了的：可变（需要 setter 或字段重新赋值）用 `@Data`；继承（extends 别的类）用 `@Data` 或 `@Value`；JPA `@Entity` 用 `@Getter` 加手写 equals（坑二）；有复杂默认值或 `@Builder.Default` 需求用 `@Builder` 全家桶；带可变集合字段的「半可变」载体用 `@Data`。纯数据快照（wire DTO、查询结果、命令参数、事件负载）一律 record。拿不准时问一句「这类的字段会变吗、有继承吗」，都不会就是 record。

## 避坑

### 坑一：@Builder 单用，丢了无参和全参构造

`@Builder` 只生成包级私有全参构造，框架反射（Jackson 反序列化、JPA `newInstance`）拿不到无参或 public 构造，直接炸。正确做法是必配 `@AllArgsConstructor` 和 `@NoArgsConstructor`，并且 NoArgsConstructor 写在前面：

```java
@Builder
@Getter @Setter
@NoArgsConstructor
@AllArgsConstructor
public class TagCreateRequest {
    private String name;
}
```

PO 和持久化类（JPA、MyBatis）需要无参构造，尤其要配。

### 坑二：@Data 上 Hibernate @Entity

`@Data` 的 equals 和 hashCode 会触达懒加载关联，导致 `LazyInitializationException`；双向关联互调会栈溢出；setter 还会破坏 JPA 实体约束。正确做法是 Hibernate `@Entity` 不用 `@Data`，只用 `@Getter`（必要字段再加 `@Setter`），equals 和 hashCode 按业务主键或 id 手写，注意 id 未生成时 null 的处理：

```java
@Entity
@Getter
public class AccountPo {
    @Id private Long id;
    private String code;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof AccountPo p)) return false;
        return id != null && id.equals(p.id);   // 按 id，未持久化(id=null)时严格按实例
    }
    @Override
    public int hashCode() { return id == null ? 0 : id.hashCode(); }
}
```

MyBatis 的纯 PO（没有关联懒加载）用 `@Data` 一般没事，有关联对象字段时同上。拿不准就按 infra 层惯例。

### 坑三：@SneakyThrows 吞受检异常

`@SneakyThrows` 绕过 `throws` 声明，调用方看不到需要 catch 或 throws，异常处理链就断了。除非确有理由（实现不允许 throws 的接口、且异常已被上层统一兜底），否则不用；替代做法是正常 `throws` 声明受检异常，或包成业务异常抛。

### 坑四：@AllArgsConstructor 做依赖注入

`@AllArgsConstructor` 会把含非依赖字段在内的全部字段塞进构造，注入用它时参数面失控。注入一律用 `@RequiredArgsConstructor`，`@AllArgsConstructor` 留给值对象和 `@Builder` 配套。

### 坑五：val 和 var 滥用丢可读性

局部变量类型明显时可以用 `val`；泛型复杂、返回类型不直观时显式写类型。

### 坑六：@Builder.Default 默认值被绕过

`@Builder.Default` 只在 builder 路径生效，走无参构造加 setter 的路径拿到的是字段原始默认（null 或 0）。有 `@Builder.Default` 的字段如果也可能走无参构造加 setter，直接在字段声明处初始化（`private int retry = 3;`）。

## 机检红线（ERROR 拦截）

三条样板红线已经升成确定性机检（java 插件 hook 编辑即拦，pre-commit 兜底，CLI ≥ 8.1.0）。命中就改注解、删样板，不做「两种写法都行」的辩护。

| 规则 ID | 拦什么 | 修法 |
| --- | --- | --- |
| `java-manual-logger` | 手写 `LoggerFactory.getLogger` 日志字段 | 类标 `@Slf4j`，删字段直用 `log` |
| `java-manual-constructor` | 纯赋值构造器（唯一 public 构造器只做 final 字段一一赋值） | 类标 `@RequiredArgsConstructor`，删构造器；原 `@param` 语义并入字段 Javadoc |
| `java-manual-accessors` | 三个以上纯样板 getter / setter | 类标 `@Getter` / `@Setter`（或 `@Data`），删样板 |

豁免边界：record、类已标 Lombok 生成注解、构造器带注解或非 public（意图构造器）、字段级 `@Getter` / `@Setter` 已托管、父类字段和带逻辑访问器。测试 fixture 故意手写的走项目豁免清单（`project.yaml` 的 `nexusops.exemptions.ignore`）。

## 验证清单

- [ ] 不可变数据载体（Java 21+）record 优先。
- [ ] 换注解时原 `@param` 注释并入字段 Javadoc。
- [ ] `@Builder` 配了 `@NoArgsConstructor` + `@AllArgsConstructor`。
- [ ] Hibernate `@Entity` 未用 `@Data`，equals / hashCode 按业务主键 / id 手写。
- [ ] 未用 `@SneakyThrows` 吞受检异常（除非确有理由并在调用处说明）。
