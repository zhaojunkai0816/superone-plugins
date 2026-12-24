---
name: java-performance-profiling
description: "Java 性能量化取证。当用户用 JMH 微基准、async-profiler 或 arthas 取火焰图、看 GC 日志或线程 dump、定位线程池瓶颈时加载。"
user-invocable: false
---

# Java 性能怎么取证

接口负载和容量用 k6 从外部测；这个 skill 只做 JVM 内的微基准与取证。

## JMH 微基准（纯计算方法）

JMH 适合集合、序列化、映射、加密、纯算法这类不涉及 HTTP、DB、网络和 Spring 上下文的选型。能通过接口测的一律用 k6 从外部测，JMH 测的是方法级常数成本，不替代端到端延迟。

禁手写 `System.nanoTime()` 循环当基准。JIT 会消除结果没被消费的计算，不预热测的是解释执行，数字都会失真。

```java
@BenchmarkMode(Mode.Throughput)
@OutputTimeUnit(TimeUnit.SECONDS)
@Warmup(iterations = 5, time = 1)
@Measurement(iterations = 5, time = 1)
@Fork(2)
@State(Scope.Thread)
public class OrderMapperBenchmark {

    private OrderMapper mapper;
    private OrderInput input;

    @Setup
    public void setup() {
        mapper = new OrderMapperImpl();
        input = Fixtures.order(); // 固定输入，避免随机噪声
    }

    @Benchmark
    public Order map() {
        return mapper.toEntity(input); // 返回值被 JMH 消费，不会被死码消除
    }
}
```

用 JMH 的 Maven 或 Gradle 插件打 fat jar 跑，或者 `mvn package` 后 `java -jar benchmarks.jar`。结果看 `Score ± Error`，只有置信区间下限也拉开时才认定有差异。记录 JDK 版本、CPU、堆参数，换机器数字不可比。

## async-profiler（CPU 与分配火焰图）

接口慢但不知道慢在哪、CPU 高但方法级 trace 看不出、怀疑频繁分配或 GC 压力时，用 async-profiler。

```bash
# CPU 火焰图（生产慎用，采样开销低但需授权）
asprof -d 30 -f cpu.html <pid>

# 分配火焰图：看谁在频繁创建对象
asprof -e alloc -d 30 -f alloc.html <pid>
```

- 火焰图看平台而不是单个尖峰：宽而平的栈是主要成本，窄尖峰多是采样噪声。
- 分配火焰图用来定位大对象和高频短命对象，对应性能编码里的「少创建」纪律。
- 线上使用要先授权并确认采样开销，容器内注意 `--cgroup` 和权限。

## arthas 在线诊断

```bash
# 方法耗时分布（含调用次数、最大/平均 RT）
trace com.example.OrderService query '#cost > 100'

# 观测入参/返回值（低频调用）
watch com.example.OrderService query '{params, returnObj}' -x 2

# 采样 CPU 火焰图（内置 profiler）
profiler start --event cpu
profiler stop --format html
```

- `trace` 只适合低频调用。高频方法改用 `monitor` 或采样，别把线上打挂。
- 先看调用次数乘单次耗时，判断是「单次慢」还是「调用太多次」。后者是 N+1 或循环内远程调用的信号。
- 用完立即 `stop`，不长期挂着。

## GC 与线程

- GC 日志看 Full GC 频率和停顿、晋升速率、老年代增长。频繁 Full GC 先找分配源头，通常不是调参数能解。
- 堆 dump 用 `jmap -dump:live,format=b,file=heap.hprof <pid>`，再用 MAT 看支配树和大对象。
- 线程 dump 用 `jstack <pid>` 连续抓三次（间隔数秒）。同一线程栈持续停在同一点才是热点，单次只是当下快照。
- 线程池看活跃线程数、队列长度、拒绝次数。队列堆积而 CPU 不高，说明是下游或锁等待，不是加线程能解。

## 判定与产物

- 火焰图和 arthas 都要给出「热点方法、调用次数、单次耗时、占比」四要素，缺一不成立。
- 结论交调用方落盘。稳定结论（长期热点、容量瓶颈）进项目架构或容量文档。

## 红线

- 禁手写 `nanoTime` 循环当基准。
- 禁未预热、单次运行就下性能结论。
- 禁线上 profiler 或 trace 不打招呼、不限时长。
- 禁拿不同机器、不同 JDK、不同堆参数的 JMH 数字直接比较。
- 禁把「加线程、调大堆」当性能结论，先给证据定位瓶颈。
