---
name: junit
description: "给后端 Java 写 JUnit 单元测试。当用户写 DomainService/BizService 单测、用 Mockito 或 AssertJ、加 JUnit 测试时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# JUnit（Jupiter）单元测试写法

为后端 Java 的 domain（纯 Java 领域服务）与 biz（编排服务）写纯单元测试，不起 Spring 容器。覆盖率采集按项目覆盖率工具执行。

## 版本基线

- JUnit Jupiter 6（Boot 4.1 BOM 管 6.0.3），5.x 测试源码直接可用；Mockito 5.23 + `MockitoExtension`；断言 AssertJ 3.27（服务测试）+ Jupiter assertions（工具测试）。
- 版本交给 Boot BOM（`junit-jupiter.version`），子模块不钉版。父 pom 残留 `junit.version` 4.x 死配置也永远引 JUnit Jupiter，禁 `import org.junit.Test`；Vintage 引擎只用于执行存量 JUnit 4 用例。
- 测试 JVM 与编译目标同款（基线 25）：高于 Mockito 适配版本时 mock 普通类会失败，见 JDK 兼容节。

## 范围：测什么 / 不测什么

| 对象 | 单测 | 怎么测 |
| --- | --- | --- |
| domain 领域服务 `*DomainServiceImpl` | 首选 | 直接 new 测，不启动容器；mock Repository 接口，测业务规则 + 异常抛出 |
| biz 编排服务 `*BizServiceImpl` | 测 | mock 掉 domain 服务，测编排 / 事务 / 权限码映射 |
| base-core 纯工具类 | 测 | 纯函数 + 边界铺满（null / 空 / 空白） |
| web 控制器 | 协议/横切测，薄代理不测 | 错误码映射、参数绑定、序列化用 standalone 帧测试；纯转发不测 |
| infrastructure 仓储实现（RepositoryImpl） | 纯逻辑测，方言不测 | 分页工具、类型映射直测；SQL 方言 / ORM 拦截链走真库容器集成 |
| Mapper | 不测 | 联查 SQL 走集成测试 |
| feign | 不测 | 声明式客户端，靠对方服务集成验证 |
| Entity / DTO / VO | 有行为才测 | 有校验 / 归一化 / 默认 / 派生 / 状态不变量才测；纯数据载体不测 |
| 枚举 / 常量 / 纯工厂 / 纯转发 | 不测 | 语言与框架已保证，测消费方可见结果 |

不写测试的对象：枚举 `values()` / `valueOf`、纯 getter/setter、纯字段赋值的工厂、纯转发、框架自身行为、只改文案的常量。

同一失败模式不在入口层与领域层各写一遍；期望值只在错误码 / 契约定义一次。不同层可观察同一现象（如入口帧与领域错误码），但命题必须是不同失败模式。判据见测试分层边界约定。

判定标准：能在进程内 `new` 出来 + 调用、不依赖 Spring 容器 / 数据库 / HTTP → 单测。需要容器或外部依赖 → 集成测试。

## 写法约定

- 类命名 `XxxServiceImplTest`（镜像被测类），放 `src/test/java/<同包>/`；方法命名 `method_whenCondition_result`，中文 `@DisplayName` 描述语义，如 `save_whenNameExists_throwsBizException`。
- 用例关联 AC：用项目约定的标注（如 `@Ac("ORDER-003-AC5")`），只标本用例直接证明的 AC；`@DisplayName` 与方法 Javadoc 只写场景描述，不写 AC ID，禁裸 `AC5` / `§4.1` / 过程语言。
- `@Nested` 按方法分组：一个被测方法一个内部类，类名用方法名（`class Save`）。
- `@BeforeEach` 用 Entity 的 builder 造真实值对象，禁 mock 值对象。
- 断言用 AssertJ：`assertThat(result).isNotNull()`；异常 `assertThatThrownBy(...).isInstanceOf(项目业务异常.class).hasMessageContaining("...")`。
- 断言优先产出侧：返回值、落库对象、日志事件、异常码；`ArgumentCaptor` 只在参数形状本身是契约时用。
- `verify` 只用于「不该发生」的负向（异常路径不落库、非法输入不触编排）；能用输出断言就不用调用次数与顺序。
- 禁 `@SpringBootTest`：起容器是集成测试。服务测试只用 `@ExtendWith(MockitoExtension.class)`。

## 范式一：服务测试（Mockito + AssertJ）

> 以下类名按项目实际替换。

```java
@ExtendWith(MockitoExtension.class)
@DisplayName("标签领域服务")
class TagDomainServiceImplTest {

    @Mock
    private TagRepository tagRepository;

    @InjectMocks
    private TagDomainServiceImpl tagDomainService;

    private TagEntity testTag;

    @Nested
    @DisplayName("保存标签")
    class Save {

        @Test
        @DisplayName("名称已存在时抛出异常且不落库")
        void save_whenNameExists_throwsBizException() {
            when(tagRepository.existsByName(any(), any(), any(), anyString())).thenReturn(true);

            assertThatThrownBy(() -> tagDomainService.save(testTag))
                    .isInstanceOf(BizException.class)
                    .hasMessageContaining("标签名称已存在");

            verify(tagRepository, never()).save(any());
        }
    }
}
```

## 范式二：纯工具测试（Jupiter 断言 + 边界铺满）

不 mock、不 Spring，`assertTrue` / `assertFalse` 直写，一个方法一个 `@Test`。要点是边界铺满：null / 空串 / 空白 / 正常 / 含空白各一态（例：`isBlank` 测 `null`、`""`、`" "`、`"\t\n\r "`、`"abc"` 五态）。

## 范式三：契约回归（独立算期望值）

测一侧独立计算期望值，禁复用被测模块的私有实现。例：测 `StringUtils.join`，期望值由本测试用 `String.join` 或手算。

## Mockito 严格模式

`MockitoExtension` 默认 `Strictness.STRICT_STUBS`：只 stub 当前用例用到的（`setUp` 里的通用 stub 某用例不用时改 `lenient()` 或下沉到用例）；`when(...)` 用精确参数值，宽匹配才用 `any()` / `anyString()` / `anyLong()`。

## Mockito JDK 兼容（mock 普通类失败的坑）

症状：mock 普通具体类整批 Error（非 Failure），报 `Could not modify all classes [..., class java.lang.Object]`，mock 接口不失败。环境问题：测试 JVM 高于 Mockito 适配版本，与被测代码无关。

- 首选解法（治本）：被 mock 的依赖走接口。biz 间、biz→domain 依赖一律接口（DDD port.in / port.out）。
- 兜底解法（治标）：依赖暂时是具体类无法改接口时，跑测试前切到与编译目标一致的 JDK（基线 25）：

```bash
export JAVA_HOME=<JDK25 路径>   # mvn -v 确认与项目 <java.version> 同款
mvn -q -Dtest=<TestClass> test
```

- 或用项目 task / maven toolchain / `.mvn/jvm.config` 固定测试 JDK，不依赖 shell `JAVA_HOME`。
- 跑测作用域：内环只跑受影响测试类（`-Dtest=<Class1,Class2>`，多模块加 `-pl <模块> -am`）；全量 `mvn test` 只在交付基线 / 公共契约 / 影响面不可判 / CI 时跑。`mvn verify` / `mvn clean` 不属于内环单测。
- 跨版本编译残留坑：高版本 JDK 编译过的 `.class` 残留后切回目标 JDK 增量编译报「找不到符号」，`mvn clean compile` 强制重编即解。

## 验证清单

- [ ] 服务测试无 `@SpringBootTest`，只用 `@ExtendWith(MockitoExtension.class)`。
- [ ] 用例以标注关联 AC 且只标本用例直接证明的 AC，标题与注释不写 AC ID，无裸 `AC5` / 过程语言。
- [ ] 异常路径 `verify(repo, never())` 验证不落库；其余断言以产出侧为主。
- [ ] 无枚举 / 纯 getter / DTO / 框架语义测试；同一期望未在其他层重复。
- [ ] 只 stub 当前用例用到的（严格模式）。
- [ ] 值对象用 builder 造真实对象，不 mock。
- [ ] 被 mock 的依赖走接口（DDD port）。
- [ ] 暂为具体类时，跑测试前切到与编译目标一致的 JDK。
