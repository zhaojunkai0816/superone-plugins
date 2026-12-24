# enforcer 规则选型

> 条件加载：选 enforcer 规则集时读。落位：入团队父 pom 的 pluginManagement + plugins（只入 pluginManagement 不生效）；无团队父 pom 时多模块仓各分组 pom 分别加，纯聚合根 pom 不传给子模块。

## 必备两条

| 规则 | 作用 | 取值 |
| --- | --- | --- |
| requireMavenVersion | 构建 Maven 版本不在区间即失败 | 与 wrapper 锁的版本一致，写区间（如 `[3.9,3.10)`）而非单点 |
| requireJavaVersion | JDK 版本不满足即失败 | 与 compiler 插件 `release` 同值（如 `[25,26)`） |

只写单点版本会把补丁升级也拦死，用区间。

## 可选三条（按仓情取舍）

| 规则 | 抓什么 | 误报代价 | 建议 |
| --- | --- | --- | --- |
| banDuplicatePomDependencyVersions | 同一 pom 内同 GA 重复声明版本 | 几乎为零 | dM 收敛完成后开启 |
| requireUpperBoundDeps | 传递依赖版本必须 ≥ 直接依赖上界 | 与「dM 仲裁使用较低版本」策略冲突时误报 | 仅当团队策略是「不降级」时启用 |
| dependencyConvergence | 全图同 GA 必须收敛到唯一版本 | 高：传递依赖里同名不同版本极常见，强拦会挡住正常升级 | 默认不开，收敛专项用 `dependency:tree` 人工判读 |

启用 dependencyConvergence 前先确认团队愿意清理全部传递冲突。

## 模板（放团队父 pom，占位按仓替换）

```xml
<plugin>
  <groupId>org.apache.maven.plugins</groupId>
  <artifactId>maven-enforcer-plugin</artifactId>
  <version>${maven-enforcer-plugin.version}</version>
  <executions>
    <execution>
      <id>enforce-versions</id>
      <goals><goal>enforce</goal></goals>
      <configuration>
        <rules>
          <requireMavenVersion>
            <version>[3.9,3.10)</version>
          </requireMavenVersion>
          <requireJavaVersion>
            <version>[25,26)</version>
          </requireJavaVersion>
        </rules>
      </configuration>
    </execution>
  </executions>
</plugin>
```

- 与 wrapper 保持同一事实：wrapper 的 distributionUrl 版本必须落在 enforcer 区间内，两处一起改。
- 验证：`./mvnw -q validate` 触发 enforcer，再用不同 JDK 干跑一次确认能拦（`JAVA_HOME=<低版本> ./mvnw -q validate` 应失败）。
