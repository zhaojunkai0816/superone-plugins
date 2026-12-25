# NexusOps 团队插件市场

NexusOps 团队的 Claude Code 插件市场：团队实践体系与运行时基础设施。通用方法论与技术栈插件由 `nexusops-plugins` 市场提供，本市场插件按需依赖它们。

## 添加插件市场

```text
/plugin marketplace add zhaojunkai0816/nexusops-team-plugins
/plugin marketplace add zhaojunkai0816/nexusops-plugins
```

## 安装

```text
/plugin install agile@nexusops-team-plugins
/plugin install project@nexusops-team-plugins
/plugin install docs@nexusops-team-plugins
/plugin install guardian@nexusops-team-plugins
```

agile 与 project 的依赖（java / react / vue / code-review 等通用插件）随安装从 `nexusops-plugins` 市场带入；agile 依赖同市场的 project。

## 可用插件

| 插件 | 用途 |
| --- | --- |
| [agile](plugins/agile/README.md) | 敏捷开发流：17 角色交付 agent + director / design / ui / quick / status 入口，交付卡与阶段门控、需求到验收全链编排、原生 worktree 并行、UI 状态契约与交付守卫 hook。 |
| [project](plugins/project/README.md) | 项目管理：项目初始化 / 上下文建设 / 团队工程标准同步与迁移、技术栈脚手架、协作契约、版本与 worktree 规范、观测与自改进闭环。 |
| [docs](plugins/docs/README.md) | 文档与知识库治理：知识库建设与整理、/docs:knowledge 的 audit / organize / curate 生命周期、知识文档审查与只读起草、prose 审查候选与记忆保鲜 hook。 |
| [worktree](plugins/worktree/README.md) | Worktree 生命周期与集成协议：派生、同步、合回、冲突解决与清理；自带合并入口脚本。 |
| [guardian](plugins/guardian/README.md) | 会话运行时守护与接续：失败循环、并发写冲突、上下文水位，超限强制交接续做。 |
| [observability](plugins/observability/README.md) | 跨项目观测采集：全事件快照、模式提炼与进程内补采，落全局台账。 |
| [dashboard](plugins/dashboard/README.md) | 项目驾驶舱入口：`/dashboard` 打开会话、覆盖率、Hooks 门禁与观测台账页面。 |
| [java](plugins/java/README.md) | Java 后端编码规范 skill 集 + PostToolUse lint hook：DDD 分层/校验/日志/异常/缓存/并发/敏感数据/接口文档/单测/Flyway/Maven/性能取证。 |
| [python](plugins/python/README.md) | Python 服务端（FastAPI）编码规范 skill 集：质量门禁/分层/接口契约/数据访问/异步/测试/可观测/性能取证。 |
| [go](plugins/go/README.md) | Go 服务端 / gRPC / CLI / worker 编码规范 skill 集。 |
| [react](plugins/react/README.md) | React 前端编码规范 skill + lint hook：编码方法论 + 注释门。 |
| [vue](plugins/vue/README.md) | Vue 3 前端 skill 矩阵：编码规范/状态管理/性能/测试专项 + lint hook。 |
| [autotest](plugins/autotest/README.md) | 自动化测试一体插件：补测编排入口 /autotest:gaps + pytest 测试一体（接口/BDD 剧本/UI 自动化）+ 测试设计与变异门 + autotest-loop 补测闭环。 |
| [code-review](plugins/code-review/README.md) | 代码审查方法论（审查者+被审者双视角）+ 各栈审查信号库 + /review 多角度并行审查入口 + pr-reviewer 合并前把关。 |
| [code-quality](plugins/code-quality/README.md) | 代码质量度量硬门：CRAP 风险分 / 源码变异与 AC 样例变异 / 结构重复检测。 |
| [devops](plugins/devops/README.md) | 本地 Docker 资产：镜像选型/多架构构建/Dockerfile/compose 编排。纯 CLI 形态，不注册常驻 MCP。 |
| [product](plugins/product/README.md) | 团队产品需求与契约规范：需求分流与文档守卫 hook + epic/feature 与 story 契约 + 技术规格与 ADR 边界。 |
| [mysql](plugins/mysql/README.md) | MySQL 查询通道（CLI skill）：表结构/元数据查询与只读 SQL 执行，连接信息走项目配置载体。 |

市场目录位于 `.claude-plugin/marketplace.json`。

## 本地开发

| 任务 | 入口 |
| --- | --- |
| 装机体检 | `bash scripts/setup-repo.sh` |
| lint / 格式化 | `bash scripts/lint-repo.sh` |
| 测试 | `bash scripts/test-repo.sh`（`--node` / `--python`） |
| 全量总检 | `bash scripts/check-repo.sh` |
| 清单校验 | `python3 scripts/check-manifests.py`、`claude plugin validate plugins/<name>` |
| 发版 | `bash scripts/release-plugins.sh --patch\|--minor\|--major <插件...> --message "<信息>"` |
| 本机插件刷新 | `python3 update-plugins.py` |
| 本机 CLI 刷新 | `python3 update-plugins-cli.py` |
| 工作空间初始化 | `/project-workspace` |
