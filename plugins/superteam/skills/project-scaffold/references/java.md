# 后端 Java 初始化标准

> superteam:project-scaffold 的后端部件 reference。只定**栈与版本与骨架**；分层职责/包结构白名单查 `java:ddd-architecture`（搭模块按其 minimal-example 对齐**包结构与目录**，不落其 task 示例业务代码，初始化禁业务代码），编码规范查 `java:java-coding-style`。

## 版本基线

| 项 | 版本 | 说明 |
| --- | --- | --- |
| Java | **25** | LTS（Boot 4.1 支持 17–25） |
| Spring Boot | **4.1.2**（starter-parent） | Boot 4.1 最新 GA。BOM 管住 jackson3/validation/lombok/commons-lang3/micrometer/flyway/pg 驱动等常用版本，子项不另钉 |
| MyBatis-Plus | **3.5.18** | `mybatis-plus-spring-boot4-starter` + `mybatis-plus-jsqlparser` 连引 |
| MapStruct | **1.6.3**（钉版） | Boot BOM 不管理；`mapstruct` + `mapstruct-processor` 连引 |
| Flyway | BOM 管（12.4.0） | 12 按 DB 拆模块，PG 必连引 `flyway-database-postgresql` |
| PostgreSQL 驱动 | BOM 管 | `org.postgresql:postgresql` |
| springdoc | **3.2.0**（钉版） | `springdoc-openapi-starter-webmvc-ui`；Boot 4 线唯一选择 |
| Swagger Annotations | springdoc 传递 | `io.swagger.core.v3:swagger-annotations-jakarta`；不单独钉版 |
| JaCoCo | **0.8.16** | 覆盖率采集（Java 25 class 文件），用法查 `jacoco:jacoco` |
| Checkstyle | **14.4.0**（钉版） | 注释门引擎；配套 `maven-checkstyle-plugin` **3.6.0** |
| maven-checkstyle-plugin | **3.6.0** | 绑 `validate` 阶段，`failOnViolation=true` |

**Boot 4 口径（与 Boot 3 的断层）**：

- **starter 新名**：`spring-boot-starter-webmvc`（对应旧名 `spring-boot-starter-web`）、`spring-boot-starter-jackson`（旧名 `-json`）、`spring-boot-starter-aspectj`（旧名 `-aop`）。旧名被上游弃用，新项目一律用新名。
- **Jackson 3**：默认 `tools.jackson`（`jackson-databind` 等搬迁），注解包仍 `com.fasterxml.jackson.annotation`。自定义序列化器/反序列化器（Redis 多态、Long→String 等）必须逐个迁到 Jackson 3 API。
- **MyBatis-Plus 包路径**：3.5.17 起 `IService`/`ServiceImpl` 在 `com.baomidou.mybatisplus.spring.service(.impl)`，旧 `extension.service` 无兼容类。
- **模块化**：starter 拆细，部分自动装配（如 H2 console）需显式引入对应 starter 才生效。

**Java 25 特性口径**：语言特性全开：record / sealed / text block（17 起）+ 21 的 switch 模式匹配 / record patterns / `SequencedCollection` + 25 正式定稿的 compact source files & instance main、flexible constructor bodies、scoped values、module import declarations。

虚拟线程按需开（Boot 配 `spring.threads.virtual.enabled=true`，IO 密集服务收益大，注意 synchronized 长持锁块会 pin 平台载体的老坑，字节数组缓冲/文件 IO 段优先挪出 synchronized）。

**preview 特性禁进生产**（如 string templates，21 时是预览、后续版本已回撤，未定稿的 API 会随 JDK 升级破坏编译）。

## 必配依赖

```xml
<properties>
    <java.version>25</java.version>
    <mybatis-plus.version>3.5.18</mybatis-plus.version>
    <mapstruct.version>1.6.3</mapstruct.version>
    <springdoc.version>3.2.0</springdoc.version>
</properties>
```

- **根 pom**：`lombok`（provided）+ `spring-boot-starter-test`（test）+ `spring-boot-configuration-processor`（optional，写 `@ConfigurationProperties` 的模块用）。
- **web 模块**：`spring-boot-starter-webmvc` + `spring-boot-starter-validation` + `spring-boot-starter-aspectj`（切面底座）+ `spring-boot-starter-actuator`（health 探活）。
  - `micrometer-registry-prometheus`（指标暴露，BOM 管版本）+ `springdoc-openapi-starter-webmvc-ui`（接口文档；webmvc 已传递 `spring-boot-starter-jackson`，不重复引）。
  - Vo 打 `@Schema`，注解纪律查 `java:java-api-doc`。
- **common 模块**：`commons-lang3`（BOM 管版本）。
- **infra 模块**：MyBatis-Plus 两件套 + PG 驱动 + Flyway 两件套（迁移脚本在 infra classpath）。
- **domain 模块**：零框架依赖（纯接口/实体/枚举/dto）。
- **MapStruct**：用到对象转换的模块引 `mapstruct` + `mapstruct-processor`（processor 置 provided；与 Lombok 共存时按 mapstruct 官方 binding 配置，查 `java:java-coding-style` 的 `references/mapstruct.md`）。
- **单测**：`h2`（test，PG 兼容模式跑 repo 层测试）；写法查 `java:junit`。

## 注释门（必配，构建期强制）

- 根目录落 `checkstyle-comments.xml`：从本 skill 的 [`checkstyle-comments.xml`](../assets/java/checkstyle-comments.xml) 原样拷贝（正典随本标准维护，禁现场改规则）；基线更新后用现行文件覆盖旧文件，存量旧注释随重构自然淘汰。注释规则 C1–C12 与语义纪律见 `java:java-coding-style` 的注释规范。
  - 旧基线机检：`java-comment-baseline`（CLI ≥ 8.4.0）报 `authorFormat` / `WriteTag @date` 等旧配置，命中即用现行文件覆盖。
- 根 pom 绑 `maven-checkstyle-plugin` 3.6.0 到 `validate` 阶段：

```xml
<plugin>
    <groupId>org.apache.maven.plugins</groupId>
    <artifactId>maven-checkstyle-plugin</artifactId>
    <version>3.6.0</version>
    <dependencies>
        <dependency>
            <groupId>com.puppycrawl.tools</groupId>
            <artifactId>checkstyle</artifactId>
            <version>14.4.0</version>
        </dependency>
    </dependencies>
    <configuration>
        <configLocation>${maven.multiModuleProjectDirectory}/checkstyle-comments.xml</configLocation>
        <includeTestSourceDirectory>true</includeTestSourceDirectory>
        <consoleOutput>true</consoleOutput>
        <failOnViolation>true</failOnViolation>
        <violationSeverity>warning</violationSeverity>
        <linkXRef>false</linkXRef>
    </configuration>
    <executions>
        <execution>
            <id>checkstyle</id>
            <phase>validate</phase>
            <goals><goal>check</goal></goals>
        </execution>
    </executions>
</plugin>
```

- 通过标准：`mvn validate` / `mvn compile` 注释门零违规（测试源码经 `allowedAnnotations` 豁免生命周期方法，保留类级 Javadoc 与格式纪律）；违规即构建红，禁 `-Dcheckstyle.skip` 绕过。

## 按需依赖（用到才引）

> 只列公共开源依赖，团队自研 base 模块不在本标准。用到才引、用到才进 properties，禁全量预铺。钉版为团队验证过的口径（与团队 base 库版本口径对齐）。

| 能力 | 依赖 | 钉版 | 备注 |
| --- | --- | --- | --- |
| Redis 缓存 | `spring-boot-starter-data-redis` | BOM 管 | 用法查 `java:redis-cache` |
| 认证 | `spring-boot-starter-security` + `jjwt-api` + `java-jwt` | 0.12.6 / 4.5.0 | 两套 JWT 并存：jjwt 新链路、java-jwt 存量校验 |
| SSO | `spring-security-oauth2-client` + `spring-security-oauth2-jose` | Security BOM 管 | OAuth2 登录与 JWT 校验 |
| 服务间调用 | `spring-cloud-starter-openfeign` + `spring-cloud-dependencies`（BOM import） | 2025.1.4 | Boot 4.1.x → 2025.1.x |
| MQ（推荐） | `spring-cloud-starter-stream-rocketmq`（Spring Cloud Alibaba） | 2025.1.0.0 | Boot 4 路线：函数式 binder 模型，不再用 `RocketMQTemplate` |
| MQ（v5 直连） | `rocketmq-client-java` | 5.2.2 | 框架无关，自行封装 `MessageQueueSender` 门面 |
| 分布式锁/幂等 | `redisson-spring-boot-starter` + `spring-boot-starter-aop` | 4.8.0 | Boot 4 用 starter；确需避开 starter 版本耦合时改裸库 `redisson` 自装配 |
| 限流/熔断 | `bucket4j-core` + `resilience4j-circuitbreaker`（配 aop） | 8.10.1 / 2.3.0 | 单机令牌桶 + 状态机熔断 |
| 国密加密 | `bcprov-jdk18on` | 1.80 | SM4-GCM 等国密算法底层 |
| 文件存储 | `spring-cloud-aws-starter-s3` | 4.2.1 | S3 兼容端点可接 MinIO/OSS/COS；建议 infra 层包 `FileStorageService` |
| Excel 导入导出 | `easyexcel` | 4.0.3 | 读写 Excel |

> `rocketmq-spring-boot-starter` 2.3.6 的构建基线仍是 Boot 2.7 / Spring 5.3，Boot 4 不推荐（自动装配机制跨代风险）；`x-file-storage` 无 Boot 4 starter。

## 模块骨架（DDD 五模块）

```
<app>-backend/
├── pom.xml                 parent（packaging pom）
├── <app>-common/           BizException / ErrorCode / PageResult（多层消费横切，第一天就建）
├── <app>-domain/           零兄弟依赖（可依赖 common）
├── <app>-infrastructure/   依赖 domain + common
├── <app>-biz/              依赖 domain + common
└── <app>-web/              依赖 biz + domain + infrastructure（启动模块）
```

模块内包结构与 pom 依赖方向（**infra → domain**，不是 domain → infra）查 `java:ddd-architecture`。

## 数据库迁移

- **PostgreSQL**；Flyway 脚本在 `<app>-infra/src/main/resources/db/migration/`，初始化只落基础设施基线 `V1__init_schema.sql`（扩展/公共 schema，**不建业务表**）；业务表由需求开发期新增 `V<n+1>`，不预置业务种子。
- 迁移只增不改：已合入的 `V<n>` 禁修改，变更新增 `V<n+1>`。

## 契约快照接线（全栈项目必配，纯后端跳过）

- 仓库根 `openapi.json` 快照是前后端契约唯一交付真相：薄脚本 `scripts/openapi-export.sh` 拉运行中服务 `/v3/api-docs`（pretty + `ensure_ascii=false`）落盘入库；前端消费端接线查 [react.md](react.md) / [vue.md](vue.md)。
- `operationId` 是前后端契约标识（前端端点语义键来源）：`@Operation(operationId = ...)` 必填且全局唯一，格式 `<资源><动作>` camelCase；资源前缀等于类级路由首段转 camelCase（`/login-logs` → `loginLogs`、`/public/...` → `public`）；动作词受控——集合查询 `List`、按 id 单资源 `Detail`、单例配置 / 二进制资产 `Get`、创建 / 编辑 `Create` / `Update`、领域动作 `Enable` / `Disable` / `Unlock` / `ResetPassword` / `Assign` / `Revoke` / `Export` 等。后端加反射契约测试校验格式与唯一性，改名视为契约变更。
- 门双检：项目检查薄入口加「生成物 vs 快照」契约过期门（离线可跑）；链路冒烟门加「快照 vs 活服务」对账步（复用运行中服务前置）。
- 纪律：接口落地即重导出 + 前端重生成，快照、生成物与后端改动同一提交。

## 变异测试（按需）

- 引擎：PIT **1.30.2** + `pitest-junit5-plugin` **1.2.3**；1.30.x 内置 ASM 9.11，支持 Java 25 class（1.19.x 会在 major 69 报 `Unsupported class file major version`）。
- 根 pom 只声明插件、不绑生命周期，按需跑 `org.pitest:pitest-maven:mutationCoverage`：

```xml
<plugin>
    <groupId>org.pitest</groupId>
    <artifactId>pitest-maven</artifactId>
    <version>1.30.2</version>
    <dependencies>
        <dependency>
            <groupId>org.pitest</groupId>
            <artifactId>pitest-junit5-plugin</artifactId>
            <version>1.2.3</version>
        </dependency>
    </dependencies>
    <configuration>
        <threads>4</threads>
        <timeoutFactor>2.0</timeoutFactor>
        <outputFormats>
            <outputFormat>HTML</outputFormat>
            <outputFormat>XML</outputFormat>
        </outputFormats>
    </configuration>
</plugin>
```

- 变更范围由脚本按 git diff 收窄 `targetClasses`；排除 DTO / 枚举 / `@Configuration` / MapStruct 生成物 / 迁移脚本 / 启动类。
- 执行脚本从 `code-quality:mutation-testing` 的 `assets/` 拷贝到 `scripts/`，不自行重写；运行日志 `.claude/logs/mutation/`，豁免台账 `scripts/mutation-exemptions.env`。

## 对账扫描面

- 读 `pom.xml` 的 properties 版本、依赖与模块结构。
- 核对注释门两件：`checkstyle-comments.xml` 与 pom 的 `maven-checkstyle-plugin` 绑定。
- 核对旧基线：`@author` / `@date` 等旧注释规则命中即列漂移。

## 冒烟验证

`mvn validate`（注释门）→ `mvn compile` → 起 health 接口。

## 专属红线

- Checkstyle 注释门必开，违规即 Gate2 红；确需放宽按规则精确 ignore，不关整族、不加 skip。
- `checkstyle-comments.xml` 从本 skill 的 [`assets/checkstyle-comments.xml`](../assets/java/checkstyle-comments.xml) 原样拷贝，禁现场改规则；规则要变先改插件发版。
- Java 注释门不设保留偏离，所有 Java 项目都必须接 Checkstyle 注释门。

## Checklist

- [ ] Boot starter-parent 4.1.2，版本集中根 pom properties。
- [ ] 五模块齐（common 第一天建），pom 依赖方向 infra→domain 无环。
- [ ] MyBatis-Plus 两件套（boot4 starter）/ MapStruct 两件套 / PG 驱动 / Flyway 两件套 / springdoc 齐。
- [ ] 注释门齐：根 `checkstyle-comments.xml` 原样拷贝 + pom 绑 `validate`（`failOnViolation=true`、`includeTestSourceDirectory=true`），`mvn validate` 零违规。
- [ ] web 模块 webmvc/validation/aspectj/actuator + prometheus 指标 + health 探活 + springdoc。
- [ ] 按需依赖不预铺：表内项用到才引、才进 properties。
- [ ] db/migration 起步 V1 基础设施基线（无业务表、无业务种子）。
- [ ] 契约快照接线（全栈项目）：导出脚本在位、根 `openapi.json` 入库、检查门 + 冒烟门对账绿。
- [ ] `mvn compile` 过 + 启动 health 200。

## 版本迁移

基线见本文件标准节。版本漂移按目标迁移，每项迁移单独提交，不与业务改动混在一起。

### JDK 升级

- JDK 17/21 → 25：根 pom `<java.version>25</java.version>`，maven-compiler `release` 25。
  - CI 镜像与运行时镜像 `eclipse-temurin:25-jre(-alpine)` 同步。

### Boot 4 跨代升级顺序

- Boot 3.x / 4.0 → 4.1.2（starter-parent）。Boot 4 是跨代升级，按下列顺序逐项迁移，每项单独验证：
  - starter 换名（旧名被上游弃用，迁移期先换名再清理）：
    - `spring-boot-starter-web` → `-webmvc`。
    - `-json` → `-jackson`。
    - `-aop` → `-aspectj`。
  - 接口文档切 springdoc 3.2.0：删旧接口文档组件依赖，引 `springdoc-openapi-starter-webmvc-ui`。
    - UI 地址切 `/swagger-ui/index.html`。
    - 配置迁到 `springdoc.*`。
    - 生产关文档改 `springdoc.swagger-ui.enabled: false`（细节查 `java:java-api-doc`）。
  - MyBatis-Plus：
    - `mybatis-plus-spring-boot3-starter` → `mybatis-plus-spring-boot4-starter`。
    - 版本 3.5.18。
    - 3.5.17+ 起包路径变为 `com.baomidou.mybatisplus.spring.service(.impl)`。
    - `IService` / `ServiceImpl` 全项目改 import（旧路径无兼容类）。
  - Jackson 2 → 3：Boot 4 默认 `tools.jackson`。
    - 自定义序列化器 / 反序列化器、`ObjectMapper` 自定义 Bean、Redis 多态序列化逐个验。
    - 注解仍 `com.fasterxml.jackson.annotation`。
  - Flyway 11 → 12（BOM 管）：PG 继续连引 `flyway-database-postgresql`，迁移脚本与命名不变。

### 依赖目标版本、换栈评估与注释门

- 依赖目标版本：MyBatis-Plus `3.5.18`（boot4 starter）、JaCoCo `0.8.16`。
  - java-jwt `4.5.0`、easyexcel `4.0.3`、redisson starter `4.8.0`、resilience4j `2.3.0`。
  - Spring Cloud `2025.1.4`、Spring Cloud Alibaba `2025.1.0.0`。
  - bcprov `1.80`、springdoc `3.2.0`。
- RocketMQ / 文件存储：`rocketmq-spring-boot-starter` 2.3.6（Boot 2.7 基线）在 Boot 4 不保留。
  - 改 SCA `spring-cloud-starter-stream-rocketmq`（编程模型要改）或 `rocketmq-client-java` 自行封装。
  - `x-file-storage` 无 Boot 4 starter。
  - 改 `spring-cloud-aws-starter-s3` 或官方 SDK 在 infra 层包 `FileStorageService`。
  - 这是换栈级迁移，只识别并指路 architect / `/superteam:director`，本 skill 不直接实施。
- 注释门（必补，不设保留偏离）：缺 `checkstyle-comments.xml` 或 pom 未绑 `validate` 时补齐。
  - 从 `java:java-coding-style` 的 `references/` 原样拷贝。
  - 绑插件：Checkstyle 14.4.0 + maven-checkstyle-plugin 3.6.0（绑法见 `standard.md` 三）。
  - `failOnViolation=true`、`includeTestSourceDirectory=true`。
  - 配置存在但与插件基线不一致（如旧版仍用 `JavadocType` / `WriteTag` 校验 `@author` / `@date`）→ 用现行两件覆盖。
    - 配置是拷贝件，禁手改 XML。
    - 补齐后 `mvn validate` 零违规。
- 冒烟：`mvn compile` → 启动 → `/actuator/health` 200。

## 陷阱清单

> 项目专属类（base 包异常构造、特定权限注解、特定缓存类、TypeHandler）不入清单，agent 运行时 Grep 项目现状按既有模式写。

### Spring Boot 3/4 / jakarta：包名与依赖迁移

#### javax 换 jakarta

- 反例：`import javax.validation.constraints.NotNull;`、`javax.servlet.*`。
- 正例：`import jakarta.validation.constraints.NotNull;`。
- 踩坑：Boot 3/4 无 `javax.*` 命名空间，编译直接报错。

#### Boot 4 starter 换名

- 反例：新项目继续写 `spring-boot-starter-web` / `-json` / `-aop`。
- 正例：`spring-boot-starter-webmvc` / `-jackson` / `-aspectj`。
- 踩坑：旧名只是 deprecated 别名，新代码用旧名即迁移债。

#### Boot 4：Jackson 3 包名与 API 断层

- 反例：沿用 `com.fasterxml.jackson.databind.ObjectMapper` 及按 Jackson 2 API 写的序列化器。
- 正例：Boot 4 默认 Jackson 3，核心包在 `tools.jackson.databind.*`（具体类路径以 Jackson 3 javadoc 为准）；注解仍在 `com.fasterxml.jackson.annotation`；定制器换代 `Jackson2ObjectMapperBuilderCustomizer` → `JsonMapperBuilderCustomizer`。
- 踩坑：跨大版本迁移，`ObjectMapper` 自定义 Bean、多态序列化器、`RedisSerializer` 要逐个验；混引 Jackson 2 兼容模块会代际错位。
- 关联：序列化约定见 `java:java-api-design`；Redis 序列化器双代对照见 `java:redis-cache`（references/redis-cache-legacy.md）。

#### Boot 4 / Framework 7：HTTP 客户端换代

- 反例：新代码用 `RestTemplate` / `RestTemplateBuilder` / `RestTemplateCustomizer`，集成测试用 `TestRestTemplate`。
- 正例：同步调用统一 `RestClient`（注入 `RestClient.Builder`），集成测试用 `RestTestClient`。
- 踩坑：RestTemplate 全家在 Framework 7.1 正式废弃，Boot 4.2 同步废弃配套设施，移除排在 Framework 8.0；新代码用即迁移债。

#### Boot 4：MyBatis-Plus 包路径迁移

- 反例：`import com.baomidou.mybatisplus.extension.service.IService;`、`ServiceImpl`。
- 正例：3.5.17+ 用 `com.baomidou.mybatisplus.spring.service.IService` 与 `...service.impl.ServiceImpl`；依赖换 `mybatis-plus-spring-boot4-starter`。
- 踩坑：boot4 starter 随包路径重构，旧路径无兼容类，编译直接失败；boot3 starter 在 Boot 4 不装配。

### 校验与文档

#### 禁类级 @Validated，参数校验用方法参数级 @Valid

- 反例：Controller 类上标 `@Validated`，想触发 `@RequestParam` 的 `@Min` 等方法级校验。
- 正例：GET 对象绑定在方法参数标 `@Valid`（`page(@Valid XxxQueryRequest req)`），走 `BindException` 返 400 + 字段错误；POST `@RequestBody` 在方法参数标 `@Valid` / `@Validated`，走 `MethodArgumentNotValidException`。
- 踩坑：类级 `@Validated` 会让该类所有方法的 `@RequestParam` / `@PathVariable` 都走 `ConstraintViolationException`，范围误伤、语义错位。
- 项目惯例：校验一律方法参数级标 `@Valid`（`@RequestBody` 可叠 `@Validated`）；全局异常处理器按项目实际类名 Grep（如 `GlobalExceptionHandler`），已统一返业务错误码 + 字段错误。

#### junit4 是死配置，实际用 JUnit Jupiter

- 反例：`import org.junit.Test;`、`@RunWith`（受父 pom junit4 版本属性误导，按项目实际）。
- 正例：`import org.junit.jupiter.api.Test;`、`@ExtendWith(MockitoExtension.class)`（经 `spring-boot-starter-test` 引入）。
- 踩坑：junit4 的 `@Test` 默认不被 surefire 执行（需 vintage-engine 才识别）；pom 里的 junit4 版本属性是模板残留、无依赖引用。写法见 `java:junit`。

#### 禁手写防御性校验，用项目自定义校验注解（若有）

- 反例：Request 字段手写 `@Pattern` 校验手机号 / 身份证；Service 里手写 `if (!Arrays.asList(0,1,2).contains(gender))`；散落手写密码强度正则。
- 正例：web 层入参用项目自定义注解（`@Phone` / `@IdCard` / `@Gender` / `@EnumValue(enumClass = XxxEnum.class)` / `@Password` / `@Url` / `@DateTime` / `@NoSpaces` / `@LongRange` / `@Distinct`，按项目实际；邮箱用内置 `@Email`）。详见 `java:java-validation`。
- 踩坑：手写正则漏边界（身份证漏校验码、手机号漏第二位 3-9）、枚举新增要改多处；项目注解已覆盖边界（`@IdCard` 走 GB 11643 三步校验、`@EnumValue` 反射读 `getCode()` 自适应 Integer / String）。
- 枚举入参一律标 `@EnumValue`，与 Jackson `@JsonCreator` 两道闸（防御深度）。
- 注：`@EnumValue` 若只有 `enumClass()` 属性、无 `value()`，必须显式写 `@EnumValue(enumClass = Xxx.class)`，简写编译不过（按项目实际注解 API）。

#### springfox 注解混入 Boot 3/4

- 反例：Controller / 模型标 `@Api` / `@ApiOperation` / `@ApiModel`，或引 `springfox-swagger2` / `springfox-boot-starter`。
- 正例：统一 OpenAPI3 注解 `@Tag` / `@Operation` / `@Schema` + `springdoc-openapi-starter-webmvc-ui`（Boot 4）。
- 踩坑：springfox 在 jakarta 下停止维护起不来；两套注解并存时扫描器只认一套，另一套是死注解。文档注解纪律见 `java:java-api-doc`。

#### 生产忘关文档页（接口清单泄漏）

- 反例：prod profile 没关文档，swagger-ui 与 `/v3/api-docs` 生产可匿名访问。
- 正例：prod 双开关 `springdoc.api-docs.enabled: false` + `springdoc.swagger-ui.enabled: false`，文档只在 dev / local 开。
- 踩坑：文档页等价于把全部接口路径与参数结构递给攻击者侦察；只关 UI 会留下可直读的 JSON 契约。配置口径见 `java:java-api-doc`。

### 持久化（MyBatis-Plus）

#### 禁用 saveOrUpdate

- 反例：一个 `service.saveOrUpdate(entity)` 同时处理新增和更新。
- 正例：create 与 update 在 domain / infra / biz / web 全层拆开，权限码 `add` / `edit` 精确对应。
- 踩坑：混用致权限边界模糊、审计不清；标签 upsert 是唯一例外。

#### 清空字段须 lambdaUpdate 显式 set null

- 反例：`entity.setField(null); service.updateById(entity);`，以为清空了字段，实际 NOT_NULL 策略跳过 null，字段原值保留。
- 正例：`lambdaUpdate().eq(归属字段).isNull(回收站).set(Po::getField, null).update();` 显式绕过 NOT_NULL 策略；DDL `NOT NULL` 列同步放开 NULL 或置语义值（如 `0` / `ORIGINAL`）。
- 踩坑：MyBatis-Plus 默认 `FieldStrategy.NOT_NULL`，「断开引用清空字段」场景（软删后清 originId）必踩。参考项目内已有清空字段的 repo impl（按项目实际类名与字段）。

#### 加密 TypeHandler + XML 动态 SQL：必须显式 typeHandler

> 体系加载 `java:java-sensitive-data`。

- 反例：XML `<if>` 里 `#{phone}` 不带 typeHandler，写明文、绕过 `@TableField(typeHandler=EncryptTypeHandler.class)`。
- 正例：XML 动态 SQL 显式 `#{phone, typeHandler=EncryptTypeHandler}`；推荐走 MyBatis-Plus LambdaQueryWrapper（TypeHandler 自动生效）。`MetaObjectHandler` 自动填充不冲突（填审计字段，不碰加密列）。
- 踩坑：`@TableField(typeHandler=...)` 只对 MP 自动生成的 SQL 生效，手写 XML 不带则走默认 StringHandler 写明文。类名按项目实际。

### 设计 / 编码约定

#### 业务枚举必须 code+label

- 反例：`public enum Status { ACTIVE, INACTIVE }` 裸枚举，DB / JSON 存 `name()`。
- 踩坑：`name()` 耦合代码标识，重命名即灾难。结构与边界转换见 `java:java-coding-style` 的 `references/enum-design.md`。

#### 业务代码不做数据清理

- 反例：应用内 `@Scheduled` 清理过期数据、purge 逻辑写进 Mapper / Service。
- 正例：业务代码只管业务；数据保留 / 清理策略归 DBA，Mapper 不写清理 SQL。
- 踩坑：保留多久、是否归档是运维决策，不归应用管。

### 注释规范

#### 注释禁单行 / 禁行尾

- 反例：`/** 单行 javadoc */`（含字段级）、`int x = 1; // 初始化`。
- 正例：javadoc 一律多行，`/**` 与 `*/` 各自独占一行；方法内单行注释在被注释语句上方另起一行用 `//`，多行用 `/* */`：

```java
/**
 * Redis 命名空间
 */
private static final String NAMESPACE = "acl";
```

- 踩坑：仓内强惯例；单行 `/** xxx */` 在字段上最易被误用。命名注释详见 `java:java-coding-style`「命名约定」「注释规范」节。
- 扫描边界（grep 统计时排除，勿误改）：
  - javadoc `<pre>` 示例块内的 `//`：文档示例代码，非真实注释。
  - 字符串字面量内的 `//`：不是注释。
  - builder / 流式链里的对齐行尾注释：仍属违规，但改法是整块字段说明整合到链上方一两行注释，不逐调用挪上去。
  - 已是多行的 javadoc 与空 `/** */` 不在单行统计内。

#### 注释复述代码 / 签名（零增量）

- 反例：`catch` 里写 `// 继续尝试下一个格式`（变量名 `ignored` 已自明）；`@param name 名称`；javadoc 首句只是方法名中文直译；类 javadoc 写「对应 xxx 表」；字段 javadoc 只写「主键 ID」。
- 正例：注释写代码看不出来的信息。空 catch 靠变量名自明不写注释，确要写就写兜底契约；`@param` 写格式 / 值域 / 单位 / 可空性及空值语义；方法注释写边界与失败语义；ORM 字段只写来源表、值域、约束。
- 踩坑：门禁只查「有没有」（C 门），评审查「有没有增量」（S4 / S7 / S8，条文见 `java:java-coding-style` 的「注释规范」）。

### 序列化约定

#### Snowflake ID 序列化 String

- 反例：Vo 用 `Long id` 直接 Jackson 序列化，输出 JSON number，前端丢精度。
- 正例：全局 Long → String 序列化（`@JsonSerialize` 或 Jackson 全局模块）；前端 id 类型用 `string`，URL 参数与比较直接用 string。
- 踩坑：19 位雪花 ID 超 JS `Number.MAX_SAFE_INTEGER`（2^53），前端 Number 截断后 id 不匹配。存量 Long id 字段是已知债，新增 id 类字段一开始就 String 序列化。

### 分层 / 模块依赖

#### 模块依赖单向，禁循环

- 反例：底层模块（base / foundation）引用上层模块（common / business）的类。
- 正例：跨层调用迁调用方到上层侧，底层不依赖上层、保持无业务语义。
- 踩坑：Maven 模块依赖单向，反向引用循环依赖、编译失败。DDD 分层详见 `java:ddd-architecture`。

#### DDD 四层 pom 照抄调用链（domain→infra 成环，P0）

- 反例：多模块 pom 照调用链写 `web→biz→domain→infra`（domain 依赖 infra、infra 零依赖）。
- 正例：编译依赖 web→biz→domain、infra→domain（infra 实现 domain 的 Repository 接口必须依赖它）；web 启动模块依赖 biz+domain+infra 组装；domain 零兄弟依赖。
- 踩坑：「domain 调 infra」是运行时经接口的调用方向，不是编译依赖方向。完整正误对照见 `java:ddd-architecture` 的 references/module-dependency.md。

### Spring / WebFlux / 网关

#### 网关 WebFlux 必须排除 tomcat-embed-core

- 反例：只设 `spring.main.web-application-type=reactive`。
- 正例：pom 排除 `tomcat-embed-core` + 设 `web-application-type=reactive`。
- 踩坑：不排除会触发 `ServletWebServerFactory` 起 Tomcat，WebFlux 路由失效。

#### path 变量提取常量名

- 反例：`HandlerMapping.URI_TEMPLATE_ATTRIBUTES`（凭记忆写错）。
- 正例：`HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE`（IDE 自动补全）。
- 踩坑：常量名长易记错；`PathContainer` 在 `org.springframework.http.server`。框架常量一律 IDE 补全。

### 工具选择

#### 禁用 hutool

- 反例：`import cn.hutool.core.util.StrUtil;`，或 pom 引 `hutool-all`。
- 踩坑：引入即拉入 JWT / 加密 / HTTP 等无关能力，违背工具最小化。替身与选用优先级见 `java:java-coding-style` 的 `references/tool-selection.md`。

### MQ

#### MQ 消费者禁抛业务异常

- 反例：`onMessage` 里 `Long.parseLong(userId)` 等解析 / 校验失败直接抛异常。
- 正例：try-catch 跳过非法数据并记 warn 日志，合法项正常处理；全非法则整批跳过不抛。
- 踩坑：RocketMQ 消费者抛异常触发默认 16 次重试后进死信，单条非法数据拖垮整批。日志规范见 `java:java-logging`。

### Java 语言 / 编译

#### 重载方法传 null 字面量歧义

- 反例：`someUtil.destination(topic, null)`，同时存在 `destination(String,String)` 与 `destination(String,MessageSendOptions)` 两重载。
- 正例：强转 `destination(topic, (MessageSendOptions) null)`，或用类型化变量传入。
- 踩坑：null 字面量同时匹配多个引用类型重载，编译器报「引用不明确」；测试或直接传 null 字面量时易踩。

#### Jackson BeanSerializerModifier：assignSerializer

> 体系加载 `java:java-sensitive-data`。

- 反例：`writer.assignSerializer(new DesensitizeSerializer(strategy))`，当 `DesensitizeSerializer extends JsonSerializer<String>` 时编译报无法转换为 `JsonSerializer<Object>`。
- 正例：`assignSerializer` 返回 void、原地改写 writer，先改再 set 回列表；形参是 `JsonSerializer<Object>`，自定义 `JsonSerializer<String>` 要 raw 转换（Jackson 惯例，运行期只 writeString 不依赖协变）。
- 踩坑：`BeanPropertyWriter.assignSerializer` 签名 void 且要 `JsonSerializer<Object>`，不 raw 转换泛型编译不过。序列化器类名按项目实际。

#### 脱敏 ThreadLocal：必须 API 封闭 try-finally

> 体系加载 `java:java-sensitive-data`。

- 反例：上下文类暴露 `set` / `remove` 给外部，业务忘 finally 清理。
- 正例：只暴露 `runWithoutDesensitize(Runnable)` / `(Supplier<T>)`，内部 try-finally 强制清零，不暴露 set / remove。
- 踩坑：Tomcat 线程池复用，ThreadLocal 泄漏后后续请求误判「跳过脱敏」致数据泄漏；API 封闭从源头杜绝。类名按项目实际。

### Spring Boot 装配

#### optional 依赖不传递 + 须叠 @ConditionalOnBean

> 体系加载 `java:java-autoconfigure`。

- 反例一：模块 A 依赖 B 标 `<optional>true</optional>`，而 A 的配置类构造注入 B 的 Bean，下游经传递拿不到 B 的 jar，启动 `ClassNotFoundException`。
- 反例二：只标 `@ConditionalOnClass(X.class)` 就装配依赖 X 的 Bean；类路径有 X 的 jar 但 Bean 惰性装配或缺配置项未创建，注入失败启动。
- 正例：装配级硬依赖（配置类注入 Bean）不标 optional；「用几个类、缺了不崩」的才 optional。装配条件叠 `@ConditionalOnClass(X.class)` + `@ConditionalOnBean(X.class)`，类在且 Bean 在才装配。
- 踩坑：optional 不传递；`@ConditionalOnClass` 只判类在类路径，不判容器里有没有 Bean。完整装配规范见 `java:java-autoconfigure`。

#### 幂等防连点：RBucket.trySet、mock 用 doReturn

> 体系加载 `java:java-concurrency-guard`。

- 反例：防连点重复提交用 `@DistributedLock`（方法结束 finally 释锁 + watchdog 续期）。第一次返回后锁立刻释放，连点的第二次能立即拿锁再次落库，防不住。
- 正例：幂等用 Redisson `RBucket.trySet(value, ttl, unit)`（即 Redis `SET NX EX`，无 watchdog、TTL 内不主动释放、到期自然失效），写固定 TTL token、方法结束不释。防超卖用 lock、防连点用 idempotent，需同时防可两注解叠加。
- mock 陷阱：`when(redissonClient.getBucket(k)).thenReturn(bucket)` 编译报「RBucket<String> 无法转换为 RBucket<Object>」（泛型不协变）；用 `doReturn(bucket).when(redissonClient).getBucket(k)` 绕过编译期类型检查。

### Maven / 构建

#### ecj 病桩 class 污染 target/classes（bean 找不到但源码明明有）

- 症状：报 `required a bean of type 'XxxConverter' that could not be found`，源码、MapStruct 生成的 `.java`、target 里的 `.class` 都看着正常。
- 先查病桩再改配置，别直接怀疑 ComponentScan / MapperScan：

```bash
javap -v target/classes/.../XxxImpl.class | grep -iE 'Unresolved|MissingTypes|InconsistentHierarchy|cannot be resolved'
```

- 三标记任一命中 = Eclipse 编译器（ecj）编译失败产出的占位 class（方法体抛 Error、带 `@Component` 但类型层级断裂）。`mvn package` 增量编译会跳过它并把脏 class 打进 jar，Spring 注册时类型不匹配。
- 修复：`mvn clean compile -pl <模块> -am`（强制 javac 与 mapstruct-processor 重新生成正常 impl），再 `javap -v` 验证无三标记，重新部署。clean 是关键，不 clean 增量编译跳过脏 class。
- 防复发：构建镜像一律走项目部署脚本（package 前必调 clean，按项目实际脚本）；真正风险是绕过脚本用 IDE 直接 Build Image。
- 补充新根因（走脚本仍偶发坏桩，Maven 侧随机）：
  - worktree 含完整子模块 pom 副本污染 Maven reactor（类解析歧义），删 worktree 缓解。
  - maven-compiler-plugin 3.11.0 + MapStruct 编译竞态（generated-sources 与主源码编译顺序不保证），重试 build 可解；根治是父 pom 加 `<proc>full</proc>` 强制注解处理顺序。
  - 诊断命令：`javap -v target/classes/.../*Impl.class | grep -cE 'Error|Unresolved'`，大于 0 即坏桩。
