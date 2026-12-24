---
name: java-api-doc
description: "Java 接口文档（springdoc / OpenAPI3）。当用户加 swagger、配 springdoc、写 @Tag/@Operation/@Schema、接口文档不显示、配生产开关或联调带 token 时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# 接口文档规范：springdoc / OpenAPI3

先 Grep pom 确认实际栈。没配文档基建时，按 [`references/java-api-doc-templates.md`](references/java-api-doc-templates.md) 自建；已有基建就跳过模板，只对齐下面的注解纪律和配置项。

## 栈与版本红线

- 唯一基线是 Boot 4 加 springdoc 3.x，引 `springdoc-openapi-starter-webmvc-ui`（3.2.0，父 pom 统一管）。
- 注解来自 `io.swagger.core.v3:swagger-annotations-jakarta`，由 springdoc 传递引入，子模块不写注解版本号。
- UI 地址是 `/swagger-ui/index.html`，JSON 契约是 `/v3/api-docs`。
- 禁 springdoc 2.x 上 Boot 4。2.x 是 Boot 3 线，会报 `NoSuchMethodError` 或 `NoClassDefFoundError`。
- 禁旧接口文档 starter 上 Boot 4，它没有 Boot 4 版本，存量项目迁移时一并删除。
- 禁混 springfox 2.x 系（`@Api`、`@ApiOperation`、`@ApiModel`、`@EnableSwagger2`）。springfox 在 Boot 3、4 下停止维护起不来，和 javax 到 jakarta 的断层一样。
- 新代码一律用 `@Tag`、`@Operation`、`@Schema`，不新混两套注解。两套并存时文档扫描器只认一套，另一套是死代码。
- 接手 Boot 2 老项目时，认得出老栈就按老栈延续，不在老项目里新混 OpenAPI3 注解。存量 Boot 3 项目升级时一并切 springdoc，不新增、不延续其他接口文档 starter。

## 注解纪律：文档是给调用方看的

- Controller 类必须标 `@Tag(name = "中文业务域")`。name 写业务语义（比如「组织上下文切换」），不写类名英文直译。
- 接口方法必须标 `@Operation(summary = "...")`。summary 面向调用方写「做什么、什么语义」（比如「切换组织上下文，注明重签 token」），不抄方法名。javadoc 和 `@Operation` 并存不冲突：javadoc 给读代码的人，`@Operation` 给看文档的人。
- Request、Vo 类和字段必须标 `@Schema(description = "...")`，description 写语义和边界。null 语义写进描述（比如「父组织 ID：建集团传 null，建下属组织传父组织 ID」）；枚举字段写清取值含义（「1 App / 2 小程序」）。
- 简单参数（`@RequestParam`、`@PathVariable`）在 summary 已经表意清楚时可以不标 `@Parameter`。有歧义（单位、格式、边界）才标，不为标而标。
- 内部端点标 `@Hidden`，actuator 转发、内部回调、管理端点不上文档。
- 统一响应包装不逐方法 `@ApiResponse` 重复声明，错误响应由全局异常处理器统一出。
- 必标纪律（类 `@Tag`、方法 `@Operation`、Request 和 Vo 的 `@Schema`）由 lint `java-controller-doc` 拦截。

## 配置与收口

- 默认 OpenAPI Bean 由 base 类 starter 提供，标题聚合 spring.application.name 加 profile，并用 `@ConditionalOnMissingBean(OpenAPI.class)` 留下游覆盖点。项目要自定义 Info 或 SecurityScheme 时，自己声明 OpenAPI Bean 就盖掉默认；禁每个业务项目各写一份全量 SwaggerConfig。
- 配 `springdoc.packages-to-scan` 扫业务包。不配会把第三方 starter 的端点一并扫进文档。
- 需要登录态调试的接口，配 Bearer SecurityScheme（在 OpenAPI Bean 里 `components().addSecuritySchemes`）。Authorize 页签粘一次 token 就全局生效，不用每个接口手贴 Authorization 头，姿势见 [`java-api-doc-templates.md`](references/java-api-doc-templates.md) 的 Bearer 节。
- 生产屏蔽用双开关，缺一不可：`springdoc.api-docs.enabled: false` 关 JSON，`springdoc.swagger-ui.enabled: false` 关 UI。只关 UI 会留下可被直接读取的 JSON 契约，只在 dev 或 local profile 开文档。生产暴露文档，等于把接口清单递给攻击者。

## 防漂移与信息泄漏

- 改字段或删参数时同步改 `@Schema` 和 `@Operation`，字段动 description 一起动。文档说谎比没文档更糟，联调按文档传参报 400 是典型事故源。
- `@Schema` 不写真实敏感样例值。手机号、身份证示例用掩码（`138****0000`），不把测试环境真值贴进 description。样例值会进文档页和 JSON 契约，不得写真实敏感值。
- Long 雪花 ID 转 String 是 Jackson 序列化层的事（全局配置或 `@JsonSerialize`），别在文档注解上做序列化补偿。Boot 4 默认 Jackson 3，自定义序列化器迁移按项目工程标准执行。

## 需求追踪号与 OpenAPI

没有可访问的文档站点，就不挂任何链接：`externalDocs` 指过去是死链，`x-requirement-id` 没有消费方也不用加。

- Java 注释（Javadoc、行内）一行即可，写「内容」，不写 AC ID（AC 关联用项目约定的标注，如 `@Ac("ORDER-003-AC5")`）；其他需求标识写全，不写裸短号与 URL。比如 `// 已引用项只能停用：删除会让历史引用悬空。`
- OpenAPI 注解（`@Operation`、`@Schema`、`@Parameter`）的 description 只写调用方需要的业务语义：字段是什么、null 含义、取值边界，不写需求 ID、不写链接。调用方解析不了，文档重组后还会变成死引用；AC 关联用方法上的项目标注（如 `@Ac`）。
- 例外，可选：团队希望在 Swagger 里能搜到需求号时，只在 `@Operation.description` 末尾加纯文本 `（需求 ORDER-003-AC5）`。不做链接、不加扩展，默认不加。

## 验证清单

写或改接口、review Controller 前逐条勾：

- [ ] 依赖树里没有 springdoc 2.x、旧 starter、springfox 残留（`mvn dependency:tree` 命中即返工）。
- [ ] 生产 profile 的 `springdoc.api-docs.enabled` 和 `springdoc.swagger-ui.enabled` 都已关闭。
- [ ] 改动字段的 diff 里 `@Schema`、`@Operation` 已同步，示例值没有真实敏感数据。
