---
name: ddd-architecture
description: "Java DDD 四层分层落地。当用户问代码放哪层、Controller/Service/Repository 怎么分、包结构怎么搭、biz 签名收实体还是散参、模块依赖成环时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# DDD 四层分层落地（web / biz / domain / infra）

项目不用战术 DDD，禁引入聚合根、值对象、领域事件结构。

调用方向和编译依赖方向是两个箭头，别混：

- 调用方向：web → biz → domain ⇢ infra。⇢ 表示 domain 经 Repository 接口调到 infra 实现。
- 编译依赖方向：web → biz → domain，另有 infra → domain，因为 infra 实现 domain 接口必须依赖 domain。

禁跨层反向依赖。domain 依赖 infra 会和「RepositoryImpl implements domain 接口」成环，编译不过，pom 的正误对照见 [`references/module-dependency.md`](references/module-dependency.md)。

## 四层职责

| 层 | 职责 | 典型类 | 禁止 |
| --- | --- | --- | --- |
| web | 协议适配：收请求、校验、组装响应 | Controller、Request、Vo、Converter | 写业务逻辑、直碰 DB |
| biz | 业务编排：调 domain 服务、跨域协调、事务边界 | `XxxBizService` | 直碰 infra、写领域规则 |
| domain | 领域服务、业务规则、Repository 接口 | DomainService、Repository、Entity | 依赖 web、依赖 infra、依赖 MyBatis |
| infra | 技术实现：Repository 实现、外部调用、DB | RepositoryImpl、Po、Mapper、Client | 写业务规则、依赖 biz |

编译依赖只有三条：web → biz → domain，infra → domain。infra 依赖 domain 是实现接口的必然，不是违规；domain 只依赖 common 和 spring-context，不依赖兄弟业务模块。

### 类名后缀

`Xxx` 前缀就是上表典型类的命名，按层套后缀：

- 领域实体必带 `Entity` 后缀：`User` 要写成 `UserEntity`，禁裸实体名。
- 业务侧：`XxxController`、`XxxRequest`、`XxxVo`、`XxxBizService` / `XxxBizServiceImpl`。
- 领域侧：`XxxDomainService` / `XxxDomainServiceImpl`、`XxxRepository` / `XxxRepositoryImpl`。
- 技术侧：`XxxPo`、`XxxMapper`、`XxxService` / `XxxServiceImpl`、`XxxClient`。
- domain 内的辅助类按语义命名，不受此限：`XxxResolver`、`XxxAdapter`、`XxxContext`。

转换器分三类，命名写全两端：

- `XxxPoEntityConverter`，在 infra 层，做 Po 和 Entity 互转。
- `XxxRequestConverter`、`XxxVoConverter`，在 web 层。
- 端点禁省：禁 `XxxPoConverter`，禁裸 `XxxConverter`。
- 实体统一叫 `XxxEntity`，所以 Po 和 Entity 的转换就是 Po 和 `XxxEntity` 的转换。

## 归层决策树

先跑协议交换测试：这段逻辑换掉 HTTP 协议之后还在不在？

- 不在（绑定 HTTP、请求响应）归 web。
- 在，再判是业务规则还是协调：业务规则（状态等于 X 则拒绝、计算某个业务值）归 domain；协调（调 A 服务加调 B 服务加事务）归 biz。
- 都不是，只是读 DB、调外部这类技术实现，归 infra。

两层都说得通时，先查既有同聚合代码定归层。仍然歧义的问用户，禁默认塞 biz。

按三步顺序落层：

1. 协议交换测试定大层。完成标准是能一句话说出换掉协议后逻辑归哪层。
2. 查包结构白名单。完成标准是子包在「包结构：按聚合分包」白名单内，没有自造包。
3. 生成后核四件套继承链。完成标准是继承链和注入面逐项对上 infra 四件套。

反例自检，命中即返工：

- Controller 里出现 `if (status == ACTIVE)`，下沉 domain 或 biz。
- BizService 直接 `xxxMapper.selectList()`，改经 domain Repository 接口。
- DomainService 注入 HTTP 客户端，外部调用归 infra。

## 包结构：按聚合分包

包组织第一维按聚合，第二维按层内子包。子包是固定白名单，禁自造；`model`、`query`、`file` 这类包是结构漂移信号，LLM 生成时高发。

| 模块 | 包组织 | 子包白名单 |
| --- | --- | --- |
| `<app>-web` | `<聚合>.<子包>` | controller、request、vo、converter |
| `<app>-biz` | `<聚合>` 根加子包 | BizService 接口平铺，impl、listener、handler |
| `<app>-domain` | `<聚合>.<子包>` | entity、repository、service、enums、dto |
| `<app>-infrastructure` | `<聚合>.<子包>` | repo、converter、client、parser、writer |

domain 按需加 `event`、`strategy` 子包。infra 的 `repo/` 内含 po、mapper、service、repository 四件套。web 的 config 和启动类放模块根包。

### 接口签名

- biz、domain 的签名收 domain 类型（Entity、dto）或 biz 自己的读模型。
- 不收 `XxxRequest`、`XxxVo`，它们止步 web 层。
- domain 的读写模型（Command、QueryDto、Result、ResponseDto）放 domain 的 `dto/`。
- biz 不建 `model/` 包。
- domain 的 `service/` 包不放 Command、Result。

### 技术实现归 infra

- 外部调用 `XxxClient` 归 infra。
- domain 需要外部数据时走 Repository 模式：domain 定义接口，infra 实现。
- 文件解析、导出这类技术实现归 infra，在聚合下按技术域建包。

### 模块级横切

- 纯 web 消费的（统一响应体、全局异常处理器、TraceId 过滤器）放 web 模块级包。
- 多层消费的（业务异常、错误码、分页对象）放公共基础模块。公共基础模块优先用公司既有的 common、core jar，没有就自建 `<app>-common`，业务模块都依赖它。
- 禁放 web：domain 抛业务异常会反向依赖。
- 禁塞 domain、common：横切不是领域内容。
- 多层消费的判据：domain 要抛它，或者签名要用它。

### 码表目录

多域按限界上下文拆枚举。共享码表注释只写契约，内部技术码不入表。码表只定放哪个模块，形态见错误码分段规范。

### base 包规则

- 应用四层模块共享应用根包 `com.<org>.<app>`，聚合直接挂在下面。
- 层名不进包路径，分层由 Maven 模块名表达。正例 `com.example.app.task.entity`；反例 `com.example.app.server.domain.iam.entity.User`。
- 公共基础、技术基建 jar 用平台级根包 `com.<org>.base.*`，和应用根包有意分离，跨应用复用，不绑应用名。包内按技术域分子包（common、security、mybatis），不按聚合。

### DTO 归位总表

后缀定语义，落位是唯一硬约束：禁的是落位错，不是叫法（`XxxDto` 主流，feign 契约用 `XxxDTO`）。

| 后缀 / 形态 | 语义 | 落位 | 边界 |
| --- | --- | --- | --- |
| Request / Vo / QO | web 协议对象 | web 的 request、vo 包 | 止步 web，biz、domain 签名不见 |
| QueryDto | 查询入参模型（特例收编） | domain 的 dto 包 | converter 转入 biz，透传到 RepositoryImpl |
| Command / Result / ResponseDto | 领域写、读模型 | domain 的 dto 包 | 禁放 domain service 包、禁进 biz model 包 |
| ListItem / Detail / ItemDto | biz 编排读模型 | biz 聚合根平铺 | biz 不建 dto、model 子包 |
| ImportRowDto / ImportResultDto | 导入导出模型 | domain 的 dto 包 | 模型归 domain，解析实现归 infra parser |
| Po | 持久化对象 | infra 的 repo/po | 禁外泄，经 converter 转 Entity |
| 跨服务 RPC 契约 | 服务间调用对象 | 独立 feign 模块 | 单应用收参放 infra client 侧 |
| 公共库 DTO | 技术域横切对象 | 平台级 common jar 技术域子包 | 随平台根包，不进应用聚合 |

搭骨架、新聚合落包、校验生成结果时，按 [`references/minimal-example.md`](references/minimal-example.md) 的目录树逐包对齐，「Checklist（骨架生成后逐包核对）」是生成高发错位对照。

## 每层代码模式

### web 层

- Controller 要薄：接请求、`@Valid` 校验、调 biz、组装响应。完成标准是一行业务判断都没有。
- 入参用 `XxxRequest`、`XxxVo`、`XxxQO`，标 `@Valid` 校验。
- 出参是统一响应体加 `XxxVo`，经 Converter 从 domain 转换。
- Converter 放 web 层，用 MapStruct，不污染 domain：`XxxRequestConverter` 做 Request 转 Entity，`XxxVoConverter` 做 Entity 与 Vo 互转。禁 controller 手写 builder、setter 组装 Entity。

### biz 层

- `XxxBizService` 只做编排：调 domain 服务、跨域协调、事务边界（`@Transactional`）。
- 拿数据经 domain Repository 接口，禁注入 Mapper、Client。
- 规则归 domain，biz 只安排先做什么、再做什么。

### domain 层

- `XxxDomainService` 封装业务规则和跨实体协调，不碰技术实现，禁注入 Mapper，禁发 HTTP。
- 实现类标 `@Service` 加 `@RequiredArgsConstructor`，Spring 组件扫描直接进容器，不在 web 写 `@Configuration` 装配类。domain 可以依赖 spring-context，单测仍可直接 `new`。
- `XxxRepository` 是接口，定义 `findById`、`save`、`queryBy`，实现在 infra。
- 「聚合」有两义，别混：写侧一致性边界归 domain，读侧多表拼装归 infra。跨聚合读侧链路的契约在 domain（Repository 接口声明领域问题），单条 JOIN 还是内存拼是 infra 的取舍。domain 零技术依赖、不写取数编排，没有业务规则的 JOIN 搬进 DomainService 是假聚合真查表。
- `XxxEntity` 要带业务行为，不是只有 getter、setter 的贫血模型。项目可以偏贫血，但至少把领域不变量校验放在实体里。

### infra 层

- `XxxRepositoryImpl` 实现 domain 的 Repository 接口，注入 IService 查库，不直注 Mapper。
- `XxxPo` 对应 DB 表，和 domain Entity 分离，经 Converter 转换，Po 不外泄。
- `XxxMapper` 是 MyBatis-Plus BaseMapper，纯数据访问，只被 ServiceImpl 持有。
- `XxxClient` 做外部调用（Feign、第三方），隔离技术细节。

repo 四件套一次建齐，判据是继承链和注入面，不是四个文件在不在：Mapper `extends BaseMapper`，Service `extends IService`，ServiceImpl `extends ServiceImpl`，RepositoryImpl 注入 IService。文件齐但继承链缺，就是空心四件套，返工。四件套结构、RepositoryImpl 查库范例、LambdaQueryWrapper 要点见 [`references/mybatis-plus.md`](references/mybatis-plus.md)。

## web 到 biz 的签名口径

biz 接口每个方法先分型再定签名。实体形态的写操作传 Entity，登录、查询、状态类操作散参直传。

### 实体写操作：Entity 入参

Controller 收 `XxxCreateRequest`、`XxxUpdateRequest`，web 层 converter 转 Entity，biz 收 Entity 加定位、关联用的标量散参。Request 止步 web 层，biz、domain 签名不见 Request。

### 登录、查询、状态类：默认散参直传

web 的 `XxxPageRequest` 只做收参和校验，controller 拆散参传 biz。大多数查询到这就完了，不造查询对象。

特例才收 `XxxQueryDto`，满足其一即可：同一组条件散参超过四个，且 biz、domain 多处复用（至少三处）；或者复杂动态条件查询，Repository 接口收查询模型比收一串标量可读。

判例：`LoginLogQueryDto` 被 page、platformPage、listForExport 和 Repository 共用。收编形态是 web 层 converter 把 Request 转 QueryDto，放 domain 的 `dto/`。biz、domain 签名收 QueryDto，透传到 RepositoryImpl，Request 仍止步 web。

禁为登录、状态迁移造 `LoginCommand` 型参数对象。

### 返回侧：用 biz、domain 侧类型

读模型配自建分页对象（如 `PageResult<T>`）：biz 平铺读模型（`XxxListItem`、`XxxDetail`、`XxxItemDto`），或 domain `dto/` 的 `XxxResponseDto`。web 层经 converter 转 Vo，禁返回 web Vo。

```java
// 正例（签名形态基准）
TestPlanCreatedResult createPlan(Long projectId, TestPlanEntity plan, List<Long> caseIds);   // 实体写：Entity 负载 + 标量定位/关联
void updatePlan(Long projectId, Long planId, TestPlanEntity updates);                        // 实体改：id 散参定位 + Entity 负载
PageResult<TestPlanListItem> pagePlans(Long projectId, String status, String keyword, long page, long pageSize);  // 查询散参
void completePlan(Long projectId, Long planId);                                              // 状态迁移散参
```

反例：`login(LoginCommand)`、`pagePlans(UserPageRequest)`，Request 进了 biz；`create(String title, String desc, Integer priority, ...)` 把实体写拆成散参，字段一多签名失控，应该收 Entity；controller 里手撸 builder 组装 Entity。

### converter 是第一选择

所有跨层映射都走 MapStruct converter：web 层 Request 与 Entity 互转、Entity 与 Vo 互转，infra 层 Po 与 Entity 互转。controller 手写 `XxxEntity.builder()` 或 setter 组装是反例，存量项目改到即迁。映射含加工逻辑时写 converter 的 default 方法，不加在 controller。

## 反模式

- 禁 pom 照抄调用链写 domain → infra：会成环编译不过，机理见 [`module-dependency`](references/module-dependency.md)「split package（共享根包的已知结果）」。
- 禁自造白名单外的子包，生成高发错位对照见 [`minimal-example`](references/minimal-example.md)「Checklist（骨架生成后逐包核对）」。
- 禁 RepositoryImpl 写业务规则，规则归 domain，infra 纯技术。
- 禁贫血 Entity 加厚 Service，领域不变量放 Entity 和 DomainService。
- 禁 repo 四件套建一半，po、mapper、service+impl、repository 一次建齐。
- 禁 Po 与 Entity 手写 setter converter，MapStruct 表达不了才手写，并 Javadoc 写明原因。

## 交付前机检

逐条跑，按注释里的判据验收：

```bash
# 1. biz、domain 不 import infra 实现类、Po、Mapper（应无输出）
grep -rnE "import .*\.(po|mapper)\.|import .*RepositoryImpl" <app>-biz/src <app>-domain/src

# 2. pom 无 domain→infra、infra→biz（均无输出）
grep -n "<app>-infra" <app>-domain/pom.xml
grep -n "<app>-biz" <app>-infra*/pom.xml

# 3. 四件套继承链逐聚合命中三行，RepositoryImpl 不直注 Mapper（后条应无输出）
grep -rnE "extends (BaseMapper|IService|ServiceImpl)" <app>-infra*/src
find <app>-infra*/src/main/java -path '*/repo/repository' -type d -exec grep -rn "private final .*Mapper " {} +

# 4. 无自造子包（应无输出）
find <app>-*/src/main/java -type d \( -name model -o -name query -o -name file \)

# 5. 包路径无层名段（应无输出）
find <app>-*/src/main/java -type d \( -name domain -o -name biz -o -name infra -o -name infrastructure \)

# 6. biz、domain 签名无 Request、Vo、QO（应无输出）
grep -rnE "\b[A-Z][A-Za-z]*(Request|Vo|QO)\b" <app>-biz/src <app>-domain/src
```

把 `<app>` 换成实际模块前缀。
