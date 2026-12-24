# nexusops-team-plugins

NexusOps 团队的 Claude Code 插件仓库（团队市场）：团队实践体系与运行时基础设施。通用方法论与技术栈插件在 `nexusops-plugins` 市场，本仓插件通过跨市场依赖引用它们。

## 技术栈

- 运行环境：Node.js ≥ 24、Python 3.11+、bash（跨平台走 Git Bash）
- 工具与检查：eslint、prettier、ruff（经 uvx 运行）、nexusops-plugins CLI

## 目录结构

- `.claude-plugin/marketplace.json` —— 团队市场注册清单（name / version / description）
- `plugins/<name>/` —— 团队插件（`superteam` / `guardian` / `observability` / `dashboard` / `java` / `python` / `go` / `react` / `vue` / `autotest` / `code-review` / `code-quality` / `devops` / `product` / `security` / `mysql`）
- `scripts/` —— 本仓开发脚本
- `.githooks/` —— 提交门禁
- `.claude/rules/` —— 插件开发规范
- `.claude/commands/project-workspace.md` —— 本仓工作空间初始化命令
- `project.yaml` / `project.example.yaml` —— 本仓团队配置与配置字段表真相源
- `update-plugins.py` / `update-plugins-cli.py` —— 刷新本机已安装的团队插件与全局 CLI 包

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

## 协作约定

- 默认只改工作区文件。commit、发版、合并、push 仅在用户明确要求时执行。
- 主工作区直接在 `dev` 分支修改与提交；需要并行隔离时再派生 worktree。
- 提交硬门：`.githooks/` 经 `core.hooksPath` 挂载；禁绕过；CLI 缺失直接拦提交，不放行。
- 过程产物 `.claude/todo/`、`.claude/plans/` 禁止入库。todo 文件名须为 `YYYYMMDD-<kebab-slug>.md`。

## 插件开发规范

- 通用结构以官方 `plugin-dev` 为准；团队约束见 `.claude/rules/plugin-authoring.md` 与 `.claude/rules/plugin-development.md`。
- 跨市场依赖写成 `{ "name": "<插件>", "marketplace": "nexusops-plugins" }`，同市场依赖写插件名字符串。
- 消费项目配置载体（`project.yaml` / `project.local.yaml`）由 `nexusops-plugins` CLI 解析；bash hook 不解析 YAML。
