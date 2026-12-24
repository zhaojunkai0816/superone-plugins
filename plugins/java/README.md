# java 插件

Java 后端编码规范 skill 集，附带一个 PostToolUse 红线 lint hook（规则由 `nexusops-plugins` CLI 执行，hook 经 `nexusops-host` 适配）。跨项目通用：编码方法论的真相源在本插件的 reference 里，不读项目本地的 rules。

## skill 清单

每个能力一个 skill：

- `ddd-architecture`：四层分层落地与归层决策。
- `java-coding-style`：命名、注释、追踪号、性能影响评估与性能编码纪律写在正文，枚举设计、工具类选用、Lombok 样板、MapStruct 对象映射、注释机检矩阵、控制流放在它的 reference。
- `java-performance-profiling`：性能量化取证，包括 JMH 微基准、async-profiler 火焰图、arthas 在线诊断、GC 与线程 dump。
- `java-validation`、`java-logging`、`java-error-handling`：校验注解、日志、异常体系，后两者配模板 reference。
- `java-autoconfigure`、`java-concurrency-guard`、`java-sensitive-data`、`redis-cache`：自动装配、并发防护、敏感数据、缓存，各配模板 reference。
- `java-api-doc`：接口文档（springdoc、OpenAPI3，面向 Boot 4）。
- `java-api-design`：REST 接口设计与契约产出物组织。
- `flyway-consolidate`：Flyway 迁移文件整合。上线前手动调 `/java:flyway-consolidate`，扫描摸底、按业务域划分、生成合并文件、空库回放比对，再给存量库重置指引；上线后只前向，禁合并。
- `maven-project-config`：Maven 配置项目化，判据是新克隆加装好 JDK 就能 `./mvnw install`。
- `maven-dependency`：Maven 依赖全生命周期治理，含落位判定树、scope 纪律、冲突收敛、升级 playbook、静态巡检脚本。
- `junit`：单元测试。Lombok 样板注解与 MapStruct 对象映射在 `java-coding-style` 的 reference。

## 交付纪律

- 语义类规范（分层依赖、枚举 code 加 label、雪花 ID 序列化等）靠 skill 保证。
- 每批性能影响评估是硬约束。`java-coding-style` 的「性能影响评估」要求每批回答三问并留结论，判定为「有」再逐条对照 `java-coding-style` 的性能编码纪律，判定为「无」也要留理由。量化验证上，Java 微基准和 JVM 取证走本插件的 `java-performance-profiling`。
- Stop 收尾复查。Stop hook 对 git 工作区未提交改动（含未跟踪文件）跑同一套引擎，有 ERROR 就 block 续跑一轮修复，用 `stop_hook_active` 护栏防循环，复查器自身失败静默、不锁会话。只有 WARN 不拦，因为 W 已由 PostToolUse 对改动文件报过，Stop 不重复，工作区长期 dirty 也不刷屏。
- SessionStart 健康探测。会话启动探测 nexusops-host 和 Node 是否就绪，缺失时经 additionalContext 一次性提示，门禁不假绿；PostToolUse 改了实现文件而本会话没动测试时提醒补测，会话内一次，不阻断。

## 来源

- 性能编码纪律（`java-coding-style` 正文）重构自京东技术《打造高性能、低CPU消耗系统—36种编码实战技巧》上 / 下篇（京东科技 黄增荣，2026-09）：[上篇](https://mp.weixin.qq.com/s/B-IPbwcQr3yp8_BJMKvdbA) · [下篇](https://mp.weixin.qq.com/s/9xTFLXnCZIzU6mdYy1VFng)。
- 方法参数上限规则（`java-max-params`，确定性门禁化）的实践参考：阿里技术《[AI 写代码越来越快，谁来守住章法？](https://mp.weixin.qq.com/s/jwPPuBWg6J9mu89rBXAXrQ)》（2026-11-17，源自 Uncle Bob 直播及其开源工具族）。

## lint 规则

规则由预设仓 `nexusops-claude-plugins-preset` 维护。项目在 `project.yaml` 声明 `nexusops.preset` 后，CLI 自动加载。用 `nexusops-plugins list` 看总表，`nexusops-plugins explain <规则ID>` 定位规则和文档，规则台账随预设仓 `docs/rules/java/` 维护。手动全量扫描用 `nexusops-plugins lint <路径>`，可选 `--stack java` 收窄。

几条重点规则：

- `java-repository-mapper-injection`、`java-service-mapper-injection`（CLI ≥ 2.9.0）把 DDD 数据访问依赖收口成 ERROR 拦截。前者禁 RepositoryImpl 直注 Mapper，必须经 repo/service 的 IService；后者禁 biz、domain 层依赖 `repo.mapper`、`com.baomidou.mybatisplus.*`、`org.apache.ibatis.*` 或 `BaseMapper`。写出来当场命中，不用等编译或人工评审。
- `java-max-params`（CLI ≥ 2.19.0）在方法形参超过四个时 ERROR 拦截，要求收拢成参数对象或 DTO，record 组件豁免。补丁式逐个加参是参数膨胀的主因，也是 AI 的高发模式。
- `java-manual-logger`、`java-manual-constructor`、`java-manual-accessors`（CLI ≥ 8.1.0）是 Lombok 样板红线三条：手写 `LoggerFactory` 日志字段、纯赋值构造器、三个以上纯样板 getter/setter，都 ERROR 拦截。record、已标生成注解的类、意图构造器豁免，条文和修法见 `java:java-coding-style` 的 `references/lombok.md`「机检红线（ERROR 拦截）」。

## 手动全量扫描

```bash
nexusops-plugins lint <file.java | dir>
```

退出码 0 表示干净或只有 WARN 档提醒，1 表示有 ERROR 档红线违规。输出首列是档位（人看时剥掉），格式为 `<档位>\tfile:line: [规则 ID] 提示`。目录递归会自动跳过 `target/`、`generated-sources/`、`build/`、`.git/`。gitignored 文件默认仍在枚举面内，构建产物留在工作区时单栈跑会拉进噪声；加 `--respect-gitignore`（CLI ≥ 1.2.0）按 `.gitignore` 过滤。

## 维护约定

- hook 失败静默，exit 0，绝不阻塞 Claude。ERROR 档红线经 PostToolUse exit 2 送 stderr（非阻断），只有 WARN 档提醒走 `hookSpecificOutput.additionalContext` 注入。
- lint 只收模式匹配可查、无需语义理解的规则；语义类规则进 skill，不塞 lint。
- 版本或描述改动须同步 `plugin.json` 和根 `marketplace.json`（逐字一致）。
