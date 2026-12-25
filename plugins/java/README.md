# java

Java 后端编码规范 skill 集，附 PostToolUse 红线 lint hook。

## 安装

```bash
claude plugin install java@superone-plugins --scope project
```

## skill

- `java-coding-style`：编码方法论、命名/注释/追踪号、性能影响评估；Lombok、MapStruct、注释机检等见 references。
- `ddd-architecture`、`java-api-design`、`java-api-doc`：分层架构与接口契约/文档。
- `java-validation`、`java-logging`、`java-error-handling`、`java-concurrency-guard`、`java-sensitive-data`、`redis-cache`、`java-autoconfigure`：校验、日志、异常、并发、敏感数据、缓存、自动装配。
- `junit`、`java-performance-profiling`：单测与性能取证。
- `flyway-consolidate`、`maven-project-config`、`maven-dependency`：迁移整合、Maven 配置与依赖治理。

## lint

规则由预设仓 `nexusops-claude-plugins-preset` 维护，项目声明 `nexusops.preset` 后自动加载。查看规则总表与说明：

```bash
nexusops-plugins list
nexusops-plugins explain <规则ID>
nexusops-plugins lint <file.java | dir>
```
