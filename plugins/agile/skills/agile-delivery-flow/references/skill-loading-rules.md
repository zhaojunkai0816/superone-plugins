# 技能加载规则

交付链按「栈 × 节点」只定 1 个核心 skill；其余 skill 由 description 发现，命中即载。核心必载未加载不开始写码。

## 栈识别（项目根特征）

| 栈 | 判定特征 |
| --- | --- |
| Java | `pom.xml` / `build.gradle(.kts)` |
| Python | `pyproject.toml` / `requirements*.txt` / `alembic.ini` |
| Go | `go.mod` / `go.work` |
| React | `package.json` dependencies 含 `react` |
| Vue | `package.json` dependencies 含 `vue` |

前后端同仓按改动面分别加载两套，改动不涉某栈则跳过。栈内细节（UI 库 / 样式 / ORM / 分层 / 构建框架）运行时 Grep 现状确认，不假设。

## 必载（团队硬性增量）

### 跨栈常载与按需

- `code-quality:quality-metrics`：质量门与补测门执行，三库缺任一即停。

### 节点 × 栈

| 节点 | Java | Python | Go | React | Vue |
| --- | --- | --- | --- | --- | --- |
| 架构 | `java:ddd-architecture` | `python:python-coding-style` | `go:go-coding-style` | `react:react-coding-style` | `vue:vue-coding-style` |
| 实现 | `java:java-coding-style` | `python:python-coding-style` | `go:go-coding-style` | `react:react-coding-style` | `vue:vue-coding-style` |
| 测试 | `tdd:tdd` | 同左 | 同左 | 同左 | 同左 |

架构节点只定落位 / 契约 / 数据模型，不产正式 spec。Python 实现仅覆盖 FastAPI，Django/Flask 如实标注不覆盖、按项目既有约定实现。测试节点作用域先于命令，默认只跑受影响集，见 [affected-test-scope.md](affected-test-scope.md)。`autotest:test-design` 归 qa-designer 核心，不在每个开发角色预载。

## 语言栈按项目安装

java / python / go / react / vue 插件不在 `plugin.json` dependencies，按项目栈安装；项目用哪套就装哪套，加载对应核心 skill（见上表）。

- Go 按需：`go:go-grpc`、`go:go-concurrency`、`go:go-error-handling`、`go:go-observability`、`go:go-cli-worker`、`go:go-testing`、`go:go-data-access`、`go:go-api-design`、`go:go-performance-profiling`。
- Python 按需：`python:python-api-design`、`python:python-data-access`、`python:python-async-runtime`、`python:python-observability`、`python:python-testing`、`python:python-performance-profiling`。
- Java / React / Vue 按需 skill 由 description 命中。

## 加载纪律

- 核心 skill 未加载不开始写码。
- 其余 skill 由 description 命中即载，不预加载；团队强制触发写在对应角色正文。
- 加载即留痕：产出注明 skill 名 + 条目名，门控证据写明对照过的规则。
- 机制规则（门控 command / 踩坑对照）按项目 AGENTS.md / `.claude/rules/` 实例化执行，缺失如实标待确认、不凭记忆、不阻塞。
