# PIT（Java 源码变异）

## 版本与插件

- PIT `1.30.2`；JUnit 5 需要 `pitest-junit5-plugin` `1.2.3`。
- PIT 1.30.x 内置 ASM 9.11，支持 Java 25 class（v69）；1.19.x 内置 ASM 9.7.1，会在 Java 25 报 `Unsupported class file major version 69`。
- Maven 插件配置放聚合 pom 或模块 pom：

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
</plugin>
```

## 命令

```bash
mvn -f <aggregate-pom> -pl <module> \
  org.pitest:pitest-maven:mutationCoverage \
  -Dthreads=4 \
  -DtimeoutFactor=2.0 \
  -DtargetClasses='<package>.*' \
  -DtargetTests='<package>.*Test' \
  -DoutputFormats=HTML,XML \
  -DmutationThreshold=<floor>
```

- PIT 1.30.x 免费版不内置 history；changed-only 用 `targetClasses` 收窄，夜间按模块全量或分批跑。需要 history 时接单独的 history 插件。
- `targetClasses` / `targetTests` 由 `scripts/mutation.sh` 从 git diff 或 `project.yaml` 生成。
- `mutationThreshold` 让 Maven 非零退出，CI 不用另写解析。
- 覆盖率不是前置；PIT 自己决定可变异位点。需要排除时用 `excludedClasses` / `excludedTestClasses`。

## 范围

- 只圈核心业务包：domain / biz / infrastructure 适配层。
- 排除 DTO、枚举、`@Configuration`、MapStruct 生成代码、Flyway 迁移、启动类、纯 getter/setter。
- 单文件位点超过 50 个先拆函数或收窄包。

## 报告

- XML：`target/pit-reports/mutations.xml`；HTML：`target/pit-reports/index.html`。
- CI 存 XML/HTML 作为 artifact；不提交 `target/`。

## 坑

- JUnit 5 没挂 `pitest-junit5-plugin` 会跑 0 个测试。
- 多模块仓从聚合 pom 用 `-f` + `-pl`，不要进模块目录直跑，避免 checkstyle 路径失配。
- `-Dcheckstyle.skip=true` 只跳过与变异无关的检查；不要跳过测试编译。
- 首次全量很贵；PR 只跑改动类，夜间用 history 增量。
