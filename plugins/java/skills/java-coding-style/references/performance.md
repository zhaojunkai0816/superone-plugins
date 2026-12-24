# 性能编码细节与正反例

正文只列任何时候都该遵守的核心规范；本文是细节技巧、正反例与踩坑，以及只在热点才值得的微优化。按主题查。

## 计算与执行路径

### 类型与数据源头一致，减少转换

同一个值在链路上反复转换，每次转换都是真实开销，转换边界也是格式校验漏洞的高发点。让参数、局部变量、返回值的类型和数据源头一致，只在边界转一次。

- 反例：方法参数是 `String orderId`，方法体内 `Long.parseLong` 两次，出口又转回字符串；`Integer` 和 `Long` 来回赋值。
- 正例：DB 是 bigint，全链路就用 `Long`，只在入口把外部字符串转成 `Long` 一次。

### 循环内字符串拼接用 StringBuilder

循环里用 `+=` 或 `+` 拼接变量，每一轮都会新建字符串对象。改成循环外建 `new StringBuilder(预估容量)`，循环内 `sb.append(...)`。

- 反例：`for (...) { result += item.getName(); }`。
- 正例：`StringBuilder sb = new StringBuilder(n); for (...) { sb.append(item.getName()); }`。
- 踩坑：编译期常量拼接豁免，只有变量在循环里拼接才是坑。lint 已拦（`java-loop-string-concat`）。

### 多条件拆分快速失败

一个 if 塞八个 `&&`，会把所有条件算完才返回错误。按命中率拆成多个 if 提前返回，廉价条件（内存判断）放前，昂贵条件（DB、远程、正则）放后。

- 反例：`if (a && b && c && d && e && f && g && h) { ... }`。
- 正例：先判内存条件命中就早退；DB、远程、正则放最后。

### 高频遍历选连续内存结构

高频、长驻、只读全量遍历的数据，不要放 `LinkedList`。用数组或 `ArrayList`，必要时启动时转好挂成 `static final`。

- 反例：高频只读全量遍历放 `LinkedList`。
- 正例：长期驻留加高频遍历用 `ArrayList`，启动时一次性转换好。
- 踩坑：别为单次遍历临时转数组，只有「高频乘长驻」才值得。

### 热循环慎用 Stream、Lambda

百万 QPS 的核心链路里，`stream().filter(...).collect(...)` 和小集合上的 `parallelStream` 都会拖慢。热点循环用普通 for，Stream 留给低频路径和复杂管道；parallelStream 只在大数据量、CPU 密集、能容忍无序时用。

- 反例：核心链路 `list.stream().filter(...).collect(...)`；小集合上 `parallelStream`。
- 正例：热点循环用普通 for；复杂管道和低频路径用 Stream。

### 配置与路由启动时解析一次

每次请求都 `config.split(",")` 现场解析是重复劳动。配置、路由表在启动时解析一次，存成 `List`、`Map` 或 `Set`，运行时直接查结构。

- 反例：每次请求 `config.split(",")`。
- 正例：启动时解析成集合，运行时查。

### 日期格式器静态常量复用

方法内每次 `new SimpleDateFormat(...)` 或 `DateTimeFormatter.ofPattern(...)` 都在重复创建。用 `static final` 常量复用；能传 `LocalDateTime` 或时间戳就别传字符串。

- 反例：方法内 `new SimpleDateFormat("yyyy-MM-dd")`。
- 正例：`private static final DateTimeFormatter F = DateTimeFormatter.ofPattern("yyyy-MM-dd");`。
- 踩坑：`SimpleDateFormat` 字段级复用并发下会产出错值而非报错，lint 已拦（`java-simple-date-format`）。

### 异常只用于异常

用 `try { parse } catch (NumberFormatException)` 控制流程、循环里高频抛业务异常，都是拿异常当分支。校验走返回值、`Optional` 或正则预检，异常只留给真正的意外路径。

- 反例：校验失败靠 catch `NumberFormatException` 控制流程。
- 正例：先正则预检或返回值判断，异常只处理意外。

### 循环不变量外提

循环条件里叠昂贵判断、循环体内每次 `format` 或查配置，都会被放大。把「输入不变结果就不变」的计算和查询提到循环外。

- 反例：`for (int i = 0; i < list.size(); i++)` 且循环条件叠昂贵判断；循环体内每次 `format`。
- 正例：`int n = list.size();` 循环外取，循环不变量全部提到循环外。
- 踩坑：`size()` 可能被 JIT 内联，但复杂条件和远程调用不会被内联。

### 高频路径复用固定消息的异常实例

QPS 峰值路径每次 `throw new` 异常，异常构造本身也要付费。消息固定的拦截类异常可提成 `static final` 实例复用（无状态）。

- 反例：峰值路径每次 `throw new BizException("参数错误")`。
- 正例：消息固定的拦截类异常提 `static final` 实例。
- 边界：只复用「必然被全局处理器转固定文案」的拦截类，需要定位根因的异常仍现抛现抓。

### 预期内失败不打全堆栈

高频 catch 里 `log.error("参数校验未过", e)`，每条都打全堆栈，开销和噪音都大。预期内失败只打 message 加业务关键标识，意外异常才带 `e`。`e.printStackTrace()` 是红线。

- 反例：高频 catch 里 `log.error("参数校验未过", e)`。
- 正例：预期内失败打 message 加业务标识，意外异常才带 `e`。

### 位运算替代 2 的幂乘除取模

对 2 的幂，`hash % 8` 写成 `hash & 7`，`level * 2` 写成 `level << 1`，状态组合用位掩码比 `List<String>` 省。

- 反例：`hash % 8`、`level * 2`、状态组合用 `List<String>`。
- 正例：`hash & 7`、`level << 1`、位掩码。
- 踩坑：只在 2 的幂且语义清晰处用，行内注释说明含义；可读性受损处宁用普通算术，非热点不做。

### Pattern 预编译静态化

方法内每次 `Pattern.compile(regex)`，或 `str.matches(regex)`（内部隐式全量编译），都在重复编译。提成 `private static final Pattern X = Pattern.compile("...");`，处处 `X.matcher(str)`。

- 反例：方法内 `Pattern.compile(regex)`；`str.matches(regex)`。
- 正例：`private static final Pattern X = ...`，复用 `X.matcher(str)`。

### equals 常量前置

`var.equals("STATUS_ACTIVE")` 在 `var` 为 null 时 NPE。把常量放前面：`"STATUS_ACTIVE".equals(var)`。

- 反例：`var.equals("STATUS_ACTIVE")`。
- 正例：`"STATUS_ACTIVE".equals(var)`。

## 对象与内存

> 只管 JVM 内的集合与内存布局，跨进程缓存治理不在本文范围。

### 避免不必要的对象创建

每次调用都 new 一个只读不变对象，或热点方法里反复拼相同前后缀字符串，都是白花的分配。

- 反例：每次调用 new 只读不变对象；热点方法内反复拼相同前缀。
- 正例：不变对象提 `static final` 常量，无状态逻辑静态化；热点上要对象池先测量，池化本身有锁和管理成本。

### 减少字段为 null

DB 列可空，代码里就会散落一堆 `if (x != null)`，漏一处就 NPE。

- 反例：DB 列可空，`if (x != null)` 散落 N 处。
- 正例：非业务必需的可空列给默认值（0、空串、枚举默认态）加 DDL 非空约束；外部入参边界一次归一化，内部不再判。

### 无状态方法用 static，常量用 static final

- 反例：工具方法全写成实例方法；常量声明成实例字段。
- 正例：不访问实例状态的方法用 `static`，常量用 `static final`。
- 踩坑：语义上属于实例状态的方法别硬扭成静态。

### 字符优先 char、字节优先 byte

- 反例：单字符标记位用 `String`（`flag.equals("Y")`）；二进制转成 String 逐字符操作。
- 正例：单字符标记用 `char c = 'Y'`，判断 `c == 'Y'`；二进制流用 `byte[]` 或 `ByteBuffer` 原生处理。

### 集合初始化预估容量

- 反例：已知要装一千条，还 `new HashMap<>()`。
- 正例：`new HashMap<>((int) (expected / 0.75f) + 1)`，`new ArrayList<>(expected)`。
- 踩坑：规模未知或很小时用默认容量，预估错反而浪费。

### 及时清空大集合、解除引用

- 反例：`static Map` 本地缓存只进不出；处理完的大 list 仍被长生命周期对象持有。
- 正例：本地缓存设上限加淘汰（LRU、`LinkedHashMap.removeEldestEntry`）；大对象用完收窄作用域让 GC 回收。
- 踩坑：跨进程可丢失的大缓存交给 Redis，本地 Map 只做小而短的缓存。

### 只读集合用不可变形态

- 反例：把内部可变 `List` 直接返回给调用方。
- 正例：返回 `List.of(...)` 或 `Collections.unmodifiableList(...)`，调用方要改时给防御性副本。
- 踩坑：不可变视图上调用方 `add` 抛 `UnsupportedOperationException`，接口文档写明只读语义。

### 包装类比较用 equals、高频计数用基本类型

- 反例：两个 `Long` 用 `==` 比较（-128 到 127 缓存内碰巧对，量一大必错）；循环计数器用 `Integer`。
- 正例：包装类一律 `equals` 或先拆成基本类型；高频计数、累加用 `int` 或 `long`。

### 字段按宽度降序声明，减少对齐填充

- 反例：实体字段交错 `boolean a; long b; int c; boolean d;`。
- 正例：按宽度分组排序，`long`、`double` → `int`、`float` → `short`、`char` → `byte`、`boolean` → 引用。
- 踩坑：只对百万级实例的缓存对象显著；普通小对象按可读性分组即可。

## 数据结构与接口形态

### 越简单越好

- 反例：为三个固定选项上「注册表加策略接口加反射工厂」；为一层包装再包一层。
- 正例：分支数、数据量在个位数到十几时，switch、简单查表、直接调用就够。
- 踩坑：先有规模预期，再上结构。

### 相同数据的多次调用一次取出

- 反例：循环内每轮 `userSvc.getName(id)`；同一方法体内查三次同一配置。
- 正例：循环外或入口一次取出存局部变量，批量场景配批量一次取一批。

### 避免重复代码

- 反例：同一段转换、校验、组装逻辑 copy 在多个方法里各自演化。
- 正例：提公共方法或工具类，调用方收敛到一处。
- 边界：同一次执行内的重复调用是「一次取出」，跨处复制的重复逻辑是提取重构，见控制流 reference 的五个手法。

### 链式 equals 换 Set.contains

- 反例：`if ("NEW".equals(s) || "PAID".equals(s) || "DONE".equals(s) || ...)` 一串七八个。
- 正例：`private static final Set<String> TERMINAL = Set.of("NEW", "PAID", "DONE");`，然后 `TERMINAL.contains(s)`。
- 踩坑：枚举场景直接用 `EnumSet` 或 `EnumMap`。

### 多层 if-else 查找换 Map 或 EnumMap

- 反例：按 `(type, state)` 双层 if-else 找 handler，十六种路径逐个扫。
- 正例：`Map<String, Handler>`（key 用 `"type:state"`）或 `EnumMap<Status, Handler>` 注册，`getOrDefault` 兜底。
- 踩坑：策略对象的注册初始化只做一次。

### 选对集合实现

- 反例：枚举做 key 用 `HashMap<MyEnum, V>`；原始类型密集计算用 `List<Integer>` 装箱。
- 正例：枚举 key 用 `EnumMap`；int 密集场景用 `int[]` 或 `IntStream`，必要时引 fastutil 原始类型集合。
- 踩坑：fastutil 是额外依赖，热点实测有差距再引。

### Map 遍历姿势

- 反例：只要 key 却遍历 `entrySet`；要 key 加 value 却用 `keySet()` 循环内 `map.get(key)` 反查。
- 正例：只要 key 用 `keySet()`；要 key 加 value 用 `entrySet()` 一次拿齐。
- 踩坑：遍历中删元素用 `iterator.remove()` 或 `removeIf`，for 内直接改抛 `ConcurrentModificationException`。

### JSON 字符串别层层透传

- 反例：`void process(String jsonBody)` 从 Controller 一路透传，每层 `JSON.parseObject` 各自取字段。
- 正例：web 入口反序列化一次成强类型 DTO，内部层层传对象，再次序列化只在出参边界。
- 踩坑：层层透传还会丢类型和校验，字段名拼错到运行时才炸。

### 空对象替 null 出参

- 反例：查询无结果 `return null`；`void` 方法加出参对象塞结果，调用方忘判就 NPE。
- 正例：集合返回 `Collections.emptyList()`；对象返回空实例（字段带默认值），或按团队惯例用 `Optional`（仅返回值）。
- 踩坑：「无结果」是正常业务态，null 出参把判空义务转嫁给每个调用方。

### 避免多重否定

- 反例：`if (!(!a.isValid() && !b.isReady()) || !(c.isEnabled()))`。
- 正例：德摩根展开成正判断；复杂条件提取命名布尔变量 `boolean allReady = a.isValid() && b.isReady();`。

### 嵌套不超过三层

- 反例：if 套 if 套 for 套 if，正常逻辑缩进到第五层。
- 正例：用卫语句先排掉异常和边界态，提前 return 或 continue，正常路径平铺。
- 嵌套预算和卫语句完整手法见控制流 reference。

### 缩小 try 范围

- 反例：整个方法体一个大 `try` 全包，`catch (Exception e)` 兜底。
- 正例：try 只包真正可能抛的最小语句段，catch 精确到异常类型，兜底交全局异常处理器。
- 踩坑：局部 try 只留给需要就地恢复或降级的点。

### 批量处理替代循环单条

- 反例：`for (Order o : orders) { orderMapper.insert(o); }` 逐条 insert；循环内逐个调远程接口。
- 正例：批量 insert（`insertBatch` 或多 values SQL）；查询用 `in` 一次取回；远程调用用对方的批量接口。
- 踩坑：这是热点链路收益最大的单条改法；超大批量要分批（每批几百，防 SQL 过长和大事务）。
