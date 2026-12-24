---
name: java-autoconfigure
description: "当用户要写 starter、公共库或 base 模块，用 @AutoConfiguration、@ConditionalOnClass 做加依赖即生效或 opt-in 惰性装配，或排查 NoClassDefFoundError 装配失败时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# Spring Boot 自动装配与公共库规范

## 何时抽公共库

一段能力被两个以上服务复用且不含业务规则，才抽模块。三条红线：不拽业务（只认通用契约）、不拽多余的栈（只引能力必需的 artifact）、平级模块互不依赖。库内 Bean 方法直 new 加构造注入，不用字段 `@Autowired`。

## 装配姿势三档

| 档 | 语义 | 适合 |
| --- | --- | --- |
| 默认装配 | 加依赖即生效，`enabled=false` 关 | 无害且人人要用的能力 |
| 惰性装配 | 按配置键触发，没配就不装配 | 重依赖、可能不接的能力 |
| @Enable 注解 | 宿主显式声明才开 | 影响面大、要求宿主知情的能力 |

默认装配必须有总开关（`enabled` 缺省 true），`matchIfMissing` 语义写进 javadoc。

## 条件守卫四铁律

- 模块级 `@ConditionalOnClass` 守门：类路径无硬依赖的第三方类型时整模块跳过，不触发 `NoClassDefFoundError`。
- 类在不等于 Bean 在：装配的 Bean 依赖「别的 auto-config 可能不装配的类型」时，叠 `@ConditionalOnBean`。
- 多重守卫按需叠加缺一不可：类在、Bean 在、开关开，覆盖「引了依赖但起不来」的组合。
- 装配级硬依赖不标 optional，否则下游经传递拿不到 jar，运行期 `ClassNotFoundException`。

## 注册与配置绑定

- 注册文件固定 `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`，一行一个全限定类名，被依赖的在前；不走 spring.factories。
- 装配类用 `@AutoConfiguration`，不是 `@Configuration`。
- 配置绑定用 `@EnableConfigurationProperties`，属性类标 `@ConfigurationProperties(prefix="<org>.<module>")`；总开关与参数进 Properties，不散落 `@Value`。

## 每个提供的 Bean 标 @ConditionalOnMissingBean

给下游覆盖点。资源型 Bean（连接、客户端）声明 `destroyMethod` 防泄漏。不标 MissingBean 的是「强制实现」，只给不允许覆盖的切面主链路留，并在 javadoc 说明。

## SPI 与可选协作

扩展点三件套：接口、默认或 Noop 实现、可选配置类。可选协作者用 `ObjectProvider` 注入加 `getIfAvailable()` 判空，不用 `@Autowired(required=false)`。复用还是复制看依赖方向：成环就复制，不成环就复用。

## 第三方封装

把第三方 `@EnableXxx` 吞进自己的 `@AutoConfiguration`，消费方加依赖即用。starter 锁死 Boot 版本或拽进冲突传递依赖时改引裸库自装配。pom 收窄，可选后端标 optional 或 provided。

## 可测性

外部交互抽成操作接口，实现类只做协议适配，单测 mock 接口。装配类不写字段注入，`@Bean` 方法直 new，构造期固定依赖。

## 细节与实现

模块骨架、四守卫装配类、Properties、EnvironmentPostProcessor、SPI 三件套、@Import 封装、惰性装配、@Enable 入口的骨架，以及条件守卫的正反例与踩坑，见 [`references/autoconfigure-templates.md`](references/autoconfigure-templates.md)。
