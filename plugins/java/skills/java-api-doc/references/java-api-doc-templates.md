# 接口文档自建模板

> 项目还没配文档基建（Grep pom 无 `springdoc` 命中）时按本模板自建。已有基建的项目只对齐注解纪律与配置项，不重复引依赖。类名/包名/业务名按项目改，联系人写团队占位不硬编码个人信息。

## 依赖与版本（父 pom 统一管）

新项目（Boot 4，springdoc 3.x），父 pom properties + dependencyManagement：

```xml
<properties>
    <springdoc.version>3.2.0</springdoc.version>
</properties>

<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>org.springdoc</groupId>
            <artifactId>springdoc-openapi-starter-webmvc-ui</artifactId>
            <version>${springdoc.version}</version>
        </dependency>
    </dependencies>
</dependencyManagement>
```

web 模块引 starter（版本号交给父 pom，不重复写）：

```xml
<dependency>
    <groupId>org.springdoc</groupId>
    <artifactId>springdoc-openapi-starter-webmvc-ui</artifactId>
</dependency>
```

- 只需 JSON 契约（不要 UI）时改 `springdoc-openapi-starter-webmvc-api`。

## OpenAPI Bean（base 类 starter 默认 Bean 口径）

公共库和 starter 收口时照此口径：

```java
@Slf4j
@AutoConfiguration
// 文档关了（springdoc.swagger-ui.enabled=false）整个配置不装配
@ConditionalOnProperty(name = {"springdoc.swagger-ui.enabled"}, havingValue = "true", matchIfMissing = true)
// 下游自有 OpenAPI Bean 即覆盖默认
@ConditionalOnMissingBean(OpenAPI.class)
public class SwaggerConfig {

    @Value("${spring.application.name}")
    private String name;

    @Value("${spring.profiles.active:dev}")
    private String profile;

    @Bean
    public OpenAPI projectOpenApi() {
        return new OpenAPI()
                .info(new Info()
                        // 标题聚合应用名 + 环境
                        .title(name + " API 文档（" + profile + "）")
                        .description(name + " 项目 API 文档。")
                        .contact(new Contact().name("team")));
    }
}
```

要点：

- 两个条件守卫缺一不可：`@ConditionalOnProperty` 管环境开关，生产关文档即不装配；`@ConditionalOnMissingBean` 管下游覆盖点。
- 可加 `@PostConstruct` 打印访问地址（`/swagger-ui/index.html`），`log.debug` 级别。

## 下游定制：Bearer SecurityScheme（联调免手贴 token）

需要登录态调试的项目，自声明 OpenAPI Bean（盖掉默认）加 SecurityScheme：

```java
@Bean
public OpenAPI openApi() {
    return new OpenAPI()
            .info(new Info().title("项目 API 文档"))
            .components(new Components()
                    .addSecuritySchemes("Authorization",
                            new SecurityScheme()
                                    .type(SecurityScheme.Type.APIKEY)
                                    .in(SecurityScheme.In.HEADER)
                                    .name("Authorization")))
            .addSecurityItem(new SecurityRequirement().addList("Authorization"));
}
```

> 免登录的项目不配，不为配而配。多模块按业务分组可加 `GroupedOpenApi`（`group()` + `pathsToMatch()`），按需。

## yml 配置（dev 开 / prod 关）

dev/local profile：

```yaml
springdoc:
  swagger-ui:
    enabled: true
    path: /swagger-ui.html   # 入口地址，访问后重定向到实际页面 /swagger-ui/index.html（springdoc 标准用法，两者并存）
    tags-sorter: alpha
    operations-sorter: alpha
    doc-expansion: full
    try-it-out-enabled: true
    url: /v3/api-docs
  # 只扫业务包
  packages-to-scan: <项目根包>
```

prod profile（双开关缺一不可）：

```yaml
springdoc:
  api-docs:
    enabled: false      # 关 /v3/api-docs JSON 契约
  swagger-ui:
    enabled: false      # 关 UI，连带默认 SwaggerConfig 不装配（@ConditionalOnProperty）
```

## 注解样例（Controller / Request）

```java
@Tag(name = "订单管理")   // 文档分组名：中文业务域，不是类名直译
@RestController
@RequestMapping("/orders")
@RequiredArgsConstructor
public class OrderController {

    @Operation(summary = "创建订单（幂等，带 Idempotency-Key 重复提交返回原单）")
    @PostMapping
    public ApiResult<OrderVo> create(@Valid @RequestBody OrderCreateRequest request) {
        return ApiResult.success(orderBizService.create(request));
    }

    @Operation(summary = "分页查订单")
    @GetMapping
    public ApiResult<PageResult<OrderVo>> page(OrderPageRequest request) {
        return ApiResult.success(orderBizService.page(request));
    }

    @Hidden   // 内部回调不上文档
    @PostMapping("/internal/sync")
    public ApiResult<Void> internalSync() {
        return ApiResult.success(orderBizService.internalSync());
    }
}
```

```java
@Schema(description = "创建订单请求")
public class OrderCreateRequest {

    @Schema(description = "收货地址 ID")
    private Long addressId;

    @Schema(description = "期望送达时间（ISO-8601，null 表示尽快送达）")   // null 语义写进描述
    private LocalDateTime expectArriveTime;

    @Schema(description = "订单来源：1 App / 2 小程序 / 3 后台代录")   // 枚举取值写清含义
    private Integer source;
}
```
