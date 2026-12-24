---
name: java-coding-style
description: "Java 后端团队编码纪律。当用户写或评审 Java 后端代码、起命名、写注释、加 getter/setter/builder、用 Lombok 或 MapStruct、做 DDD 分层或分批编码时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# Java 后端编码方法论

写任何新 Java 代码都默认适用两条强制标准，它们先于下面的流程，也不随项目配置开关：

1. 注释门。public 类型、方法和字段要带 Javadoc。类型不写 `@author`、`@date`，归属和日期交给 git。`@param`、`@return` 按需写：有签名看不出的信息（格式、值域、单位、可空性）才写；缺标签放行，写了就要非空且参数名对齐。方法体显式 `throw` 的异常必须写 `@throws` 并说明触发条件。空注释和裸 `TODO` 不留。这是写代码的默认行为，项目 Checkstyle 只是机检兜底。注释的内容质量与追踪号纪律见「注释规范」。
2. 接口文档铁律。web 层的 Request、Vo 类和字段必须标 `@Schema(description=...)`，null 语义和取值边界写进描述；Controller 方法标 `@Operation` 摘要。未标就是缺陷，不是风格选择。

## 命名约定

- DTO 全拼不缩写：请求用 `XxxRequest`，响应用 `XxxResponse`（web 层也可以用 `XxxVo`），禁 `XxxReq`、`XxxResp`；普通 DTO 用 `XxxDTO`。
- Controller 一文件一类，一个 `.java` 只放一个 Controller。
- 实体和持久化命名：实体用 `XxxEntity`（不是裸 `Xxx`），持久化用 `XxxPo`，分页参数用 `pageNum`、`pageSize`。
- 集合用复数：`tenants`、`members`，禁 `tenantList`、`memberArrayList`。
- 枚举类型字段必须逐项注释，说明每个数据项用途。错误码枚举的项注释只写码值语义、默认用户文案、归属段，禁写 story、ADR 或领域内部决策。

## 专题规则，按需加载

- 业务枚举：有持久化或跨层语义的枚举用数字 code 加 label，禁 `name()`、`ordinal()`。结构、反向禁用和 DB/API 边界转换细则见 [`references/enum-design.md`](references/enum-design.md)。
- 工具类：新增工具能力前，按 JDK、Spring、Commons、项目 base 的顺序查现成，找到就不自建。优先级表、可自建边界和反例见 [`references/tool-selection.md`](references/tool-selection.md)。
- 对象样板：DTO、VO、Entity 出现重复 getter/setter、全参构造、builder、toString、日志字段，一律用 Lombok 注解（`@Data` / `@Builder` / `@RequiredArgsConstructor` / `@Slf4j`），禁手写样板。依赖注入固定 `@RequiredArgsConstructor`；Hibernate `@Entity` 禁 `@Data`（懒加载 equals 会炸）；`@Builder` 必配无参 + 全参构造。细则与避坑见 [`references/lombok.md`](references/lombok.md)。
- 跨层映射：web 层 domain↔Vo、infra 层 Entity↔Po 之间一律用 MapStruct，禁手写转换循环或逐字段 set。`enum→Integer` 默认调 `ordinal()` 会静默错数据，出参必须写 `getCode()` expression、入参用 default method 调 `fromCode`。陷阱与写法见 [`references/mapstruct.md`](references/mapstruct.md)。

## 注释规范

每条注释先过增量测试：整条删掉后读者不丢信息，就删。

机器门（C1–C12，构建期 Checkstyle 强制）：

| 编号 | 规则 |
| --- | --- |
| C1 | 类、接口、枚举、record、注解必须有 Javadoc |
| C2 | public 方法与构造器必须有 Javadoc；私有方法与实现类不强制 |
| C3 | public 字段必须有 Javadoc |
| C4 | 枚举常量逐项说明取值差异；名称与 message 已自明的不写 |
| C5 | 禁单行 Javadoc，`/**` 与 `*/` 各占一行 |
| C6 | 禁行尾注释，`//` 另起一行写在语句上方 |
| C7 | Javadoc 首句成句，以「。」结尾 |
| C8 | 块标签前空一行 |
| C9 | 块标签描述非空 |
| C10 | `@param` / `@return` 按需写，写了则参数名对齐、描述非空 |
| C11 | 方法体显式 `throw` 的异常写 `@throws` 触发条件 |
| C12 | 禁空注释、空块注释与裸 `TODO` / `FIXME` / `XXX` |

C2 豁免：`@Override`、测试生命周期方法、trivial accessor（get/is/set 纯读写）、Lombok 生成成员；私有方法与实现类只在偏离契约时写。

### 字段与类注释

字段与类注释只写「是什么」：字段一句话短标签；类一句话说明职责，有非显然机制时用短行列 1–3 条（读 / 写 / 降级），不写注入关系、继承策略、填充规则和调用方行为。

- 正例：`users 表持久化对象。`、`主键。`、`用户仓储。`、`转换器。`
- 类正例：`会话仓储缓存装饰器。` 后接三行短句：读走快照、写后提交点删缓存、Redis 异常 fail-open。
- 反例：`主键（雪花 ID，代码侧生成）。`、`会话仓储（禁用、重置密码时吊销全部会话）。`、`用户仓储实现：注入 UserService 收口查库，Po 不外泄（经 converter 转 Entity）。`
- 依赖注入字段同样保留一句短标签，按类型语义起名（`用户仓储。` / `登录日志服务。` / `转换器。`），不因类型名自明就删。
- 方法注释的长说明拆成短行或列表，一段不超过两行；先说结论，再写为什么。
- 多段说明用 `<p>` 分段，列表用 `<ol>` / `<ul>`；源码换行不构成段落。
- 单行按语义断行，不把三句挤成一行，也不让一句无意义地跨三行。

### 注释里的追踪号

追踪号是指针不是说明，注释必须自包含，删掉编号后信息不能变少。

- 一行写完：常规业务注释一行即可。AC 关联用项目约定的标注（如 `@Ac("ORDER-003-AC5")`），注释不写 AC ID；引用其他需求标识时写完整 ID，不写裸短号，不写 URL（没有可访问的文档站点时链接是死链）。
- 编号必须可解析：项目有统一需求编号体系（全局唯一、有登记索引）时才用尾注引用，编号来自登记索引，禁自造局部编号（`story-xxx` 文件名、孤立 `AC2`、`§4.1` 章节号都不能跨文件解析）。
- 内容在前，编号在后：编号不能代替机制或约束说明，只挂编号的注释视为不完整。
- 限粒度：只标在非显然的业务规则、不变量、关键决策处（类或方法级），不逐字段堆编号，满屏即噪声。
- 编号生命周期：ID 在需求文档 frontmatter 定义、永不复用；文件改名不动 ID；索引由脚本生成；配套校验脚本查死引用和孤儿需求，在 CI 或项目门禁跑。
- 禁过程痕迹：「二轮」「拍板」「评审 P2-2」「待确认点」都不进注释，那是过程记录不是持久知识。
- ADR、不变量编号只能作尾注，必须同时写出决策内容（比如「明文不落库：current_value 存掩码、密文走 secret_value。ADR-0008 L1」），编号不单独承载信息。
- 共享契约模块从严：错误码枚举、公共 DTO、跨域契约只放契约信息和可解析需求尾注。
- 严重度：默认 P1，review 提醒，不硬拦；共享契约模块外溢域知识时作审查门对照。

正例：

```java
// 已引用项只能停用：删除会让历史数据引用悬空，停用后新填写不可选。
// 对应的 AC 关联写在方法上的 @Ac 标注里，不写进注释。
```

```java
/** 同步失败原因词表：外部采集不可达 / 凭证失效 / 报表格式变更 / 解析失败，落库取 code。 */
```

反例：

```java
// 字典项删除前置判定(story-dict-item-manage AC5)。
```

### @param 和 @return 的描述纪律

`@param`、`@return` 不再由 C10 强制覆盖全部参数，缺标签放行；写了就必须有增量，描述不得只复述参数名或类型（S4、S7）。描述要写签名看不出来的信息：格式、值域、单位、可空性以及空值语义。机器只查「写了的是否非空、参数名对齐」（C9），增量判断归评审。

- 反例：`@param name 名称`、`@param code 编码`，删掉描述读者一点不亏，纯属过门。
- 正例：参数有约束就写进描述：

```java
/**
 * ……
 * @param fiscal 年度，四位数字；null 时按当前年度
 * @param msg   展示给用户的错误描述，空串时用默认文案
 * @return 解析结果；格式不支持时返回 null，由调用方兜底
 */
```

- 判断方法：描述删掉后，读签名的人是否丢信息；只复述名称就是丢不了，不合格。
- 同一约束只写一处：接口或父类写过，`@Override` 实现不再抄。

### web 层注释密度

> 前置铁律：Request、Vo 类和字段必须标 `@Schema(description=...)`。这一节只解决 @Schema 和 javadoc 并存时的去重，未标 @Schema 不构成豁免。

web 层 DTO 字段已经用 `@Schema(description=...)` 表达语义，字段级 javadoc 不再重复；Controller 方法的 `@Operation(summary=...)` 已经承担文档摘要，方法 javadoc 首句不与 summary 同文。

- 反例：字段 javadoc 只是把 `@Schema` 描述抄一遍；方法 javadoc 首句只是 summary 原文，同文即双份维护。
- 正例：字段和方法 javadoc 写文档注解没有的实现约束和标注取舍（校验注解的防御意图、null 放行语义、上限取舍依据、幂等约束、失败路径）：

```java
/**
 * 空间编码。组织内唯一，常作 URL 标识；
 * 禁含空白字符，防空格致 URL / 匹配异常。
 */
@Pattern(regexp = "^\\S+$")
@Size(max = 50)
@Schema(description = "空间编码")
private String code;
```

- Controller 正例形态：javadoc 首句写 summary 放不下的语义（比如「修改计划。仅未审批单可改，主表字段不动只更新明细」），summary 保持调用方视角短语；`@param`、`@return` 有格式、值域、可空性等增量时写。
- 类级 javadoc 保留，说明 DTO 职责和设计意图（比如「状态变更走 /status 接口，本接口不 set status 以免绕过状态机」），不与 `@Schema` 重复。
- 判断方法：字段或方法 javadoc 删掉后信息一点不少（都在文档注解里）就删；删掉会丢约束取舍就留。

> 适用范围：web 层 DTO 字段和 Controller 方法摘要；domain、biz、infra 的实体、Service、枚举仍按原注释规范。

### ORM 注释密度

持久化对象（Po、Entity）的 `@TableName`、`@TableField`、`@TableId` 已经声明表名和列名映射，字段 javadoc 不再逐字复述注解内容：

- Po / 实体字段没有 `@Schema`，字段 javadoc 是唯一文档处，每个字段保留一句短标签；策略、填充、列名推断这些理由不写。
- 不写注解已经表达的：列名映射（`@TableField("is_admin")` 旁不再写「is_admin 列」）、`@TableId` 的类型、审计字段的填充注解。
- 该补的增量照写：来源表、值域、可空与清空语义、存储取舍（比如「与 key 同生共灭」）、单位。

机检：`java-orm-doc-duplicate`（类表名或字段列名同文，ERROR）加 `java-orm-doc-boilerplate`（纯标签词，WARN 启发式），需 CLI ≥ 8.5.0。

## DDD 四层落地

后端按 web、biz、domain、infra 四层组织：

| 层 | 职责 | 禁止 |
| --- | --- | --- |
| web | Controller、入参校验、响应组装 | 业务逻辑 |
| biz | 业务编排、调用 domain 服务、事务边界 | 直接碰 infra |
| domain | 领域服务、业务规则、Repository 接口 | 依赖 web、依赖 infra |
| infra | Repository 实现、外部调用、DB | 业务规则、依赖 biz |

- 调用方向是 web → biz → domain ⇢ infra，其中 ⇢ 表示 domain 经 Repository 接口调到 infra 实现。
- 编译依赖方向是 web → biz → domain，外加 infra → domain，因为 infra 实现 domain 接口必须依赖它。
- 禁 domain → infra，多模块下会成环，编译不过。
- 归层判断：换掉 HTTP 协议这段逻辑还在，就归 biz 或 domain；不在就归 web。
- 包结构白名单、归层决策树、DTO 落位、模块依赖与各层代码模式，见 `java:ddd-architecture` 的完整分层规范。

## 分批编码与 Gate

每批改完就跑 Gate，绿了再下一批，不攒着；任一 Gate 红就返工当前批。

1. 编译：`mvn -pl <改动模块> -am compile`（或项目对应命令）通过。内环只做增量编译，不 `clean`、不 `package`、不 `verify`。项目接入注释门机检时，`validate` 阶段的 Checkstyle 违规即编译门红。门禁配置由项目根 `checkstyle-comments.xml` 承担（项目脚手架提供）。
2. 风险打分：人工审 diff 自评。顺带对照顶部铁律二：本批新增或改动的 web 层 Request、Vo 已标 `@Schema`，Controller 已标 `@Operation`。
3. 受影响单测：跑 `mvn -pl <改动模块> -am -Dtest=<受影响测试类> -Dsurefire.failIfNoSpecifiedTests=false test` 通过，不是全量。全量只在交付基线、公共契约、影响面不可判或 CI 时跑，并写触发条件。返工只重跑失败与受影响用例。
4. 性能影响评估：每批必做，见下一节。

Gate 命令以项目实际为准：Grep 项目构建脚本或 AGENTS.md 拿真实命令，拿不到就用门禁底稿的通用形态，不凭记忆臆造。

## 性能影响评估（每批必做）

每批改动都要回答三个问题，并在批次输出里留结论，不允许「没想过」：

1. 放大效应：这段代码在请求路径、循环体内、还是每请求执行一次？调用频次和单次成本的乘积被放大多少？
2. 规模效应：处理的数据量（行数、条数、字节）随业务增长吗？有没有全量加载、无界集合、缺分页、缺索引？
3. 重复与远程成本：有没有循环内 IO、远程调用、重复计算、重复序列化、可复用结果没复用、锁持有过久？

结论三态写进本批输出：`性能影响：无（理由）`、`有（已按 X 处理）`、`待确认（原因 + 待测点）`。

判定为热点时逐条落实。以下是任何时候编码都该顺手做对的核心规范，不是可选项：

- 循环内禁逐条 DB 或远程调用，改批量；超大批量分批（每批几百）。N+1 是最高发的性能坑。
- 循环不变的计算、解析、格式化提出循环外；正则 `Pattern`、日期 `DateTimeFormatter` 用 `static final`，循环内 `Pattern.compile` 和字段级 `new SimpleDateFormat` 有 lint 拦。
- 查找用 Map 或 EnumMap；只取 key 用 keySet、key 和 value 都用 entrySet；一串 equals 判断换 `Set.contains`。
- 异常只用于真正的意外路径，不用异常控制流程；预期内失败只打 message 加业务标识，不打全堆栈。
- 类型与数据源头一致，少做无谓转换；高频路径少分配对象。
- 查询无结果时集合返回 `emptyList`、对象返回空实例，别 `return null` 把判空转嫁给调用方。
- 已知规模的大集合预估容量；长驻集合和本地缓存设上限并淘汰。

细节技巧、正反例，以及只在热点才值得的微优化（位运算、字段宽度排序、对象池等）见 [references/performance.md](references/performance.md)。
- 涉及缓存、DAO、表结构时按对应方法论对照，表结构设计按数据层设计方法论对照。
- 批内无法定论，就列入待确认点，交付时给出验证方式，不得默认无影响：接口负载压测按性能验证方法论执行，Java 微基准与 JVM 取证用本插件的 `java-performance-profiling`。
- 评估必做不等于微优化必做：判定不是热点的微优化不做，可读性优先。「不做」是评估结论，不是跳过评估的理由。

## base 依赖处理（项目有团队 base 库时）

- 改了 base 先 `mvn install -DskipTests` 再编译下游。下游编译从本地 .m2 拉 base，不 install 就拉到上一版，编译报符号缺失，或者行为是旧的。
- base 版本号变更要 bump 修订号（`0.0.N` → `0.0.(N+1)-SNAPSHOT`，不突破 `1.0.0`），只 bump 改动模块并同步下游。否则快照缓存复用旧 jar，容器起不来。
- 不改 base 只消费时，确认本地 .m2 有对应版本。

## 踩坑返工（编码中即时对照）

命中即记、即修。各 reference 的加载时机：

- 控制流结构与分支密度，读 [`references/control-flow.md`](references/control-flow.md)。lint hook 命中嵌套或 else-if 时必读。
- 注释门机器规则见本节 C1–C12；构建配置由项目根 `checkstyle-comments.xml` 承担（项目脚手架提供）。
- MQ 消费者禁抛业务异常：解析或校验失败时 try-catch 跳过并记 WARN。
