---
description: 本仓库工作空间初始化（手动触发）——新 clone / 新机器跑一次：环境体检、安装开发依赖与 git hooks、检查团队 CLI 与规则预设，最后复核。不碰插件业务内容。
argument-hint: '<可选：一段说明，如「只体检不安装」>'
allowed-tools: Bash, Read, Grep, Glob, TodoWrite, AskUserQuestion
---

# /project-workspace — 本仓库工作空间初始化

把本仓开发所需的本机环境一次准备好。安装动作先说明要装什么、影响哪些检查，用户确认后再执行；用户说「只体检」时只跑体检与复核。

## 1. 环境体检

```bash
bash scripts/setup-repo.sh --check
```

体检项：git / Node ≥ 24 / npm / Python 3.11+ 与 PyYAML / jq / uv 或 ruff / nexusops-plugins / nexusops-host / nexusops-insight；可选 claude / code-review-graph / docker。

## 2. 安装缺失

按体检输出逐项安装；用户不装时记「跳过」并说明影响。

| 能力 | 检查 | 安装 |
| --- | --- | --- |
| Node ≥ 24 + npm | `node --version` | nvm / fnm / 官网安装 |
| Python 3.11+ + PyYAML | `python3 --version`；`python3 -c 'import yaml'` | 系统 Python + `python3 -m pip install pyyaml` |
| jq ≥ 1.6 | `jq --version` | `brew install jq` |
| uv / ruff | `command -v uvx` 或 `command -v ruff` | `https://docs.astral.sh/uv/` |
| nexusops-plugins | `command -v nexusops-plugins` | 团队 CLI 分发（Node ≥ 24），或 `NEXUSOPS_RULES_BIN` 指可执行文件 |
| nexusops-host | `command -v nexusops-host` | 团队 CLI 分发，或 `NEXUSOPS_HOST_BIN` |
| nexusops-insight | `command -v nexusops-insight` | 团队 CLI 分发 |
| nexusops-knowledge | `command -v nexusops-knowledge` | 团队 CLI 分发 |
| nexusops-observability | `command -v nexusops-observability` | 团队 CLI 分发 |
| nexusops-autotest | `command -v nexusops-autotest` | 团队 CLI 分发 |
| claude CLI（可选） | `command -v claude` | 安装 Claude Code；没有时 `check-repo.sh --skip-official` |
| code-review-graph（可选） | `command -v code-review-graph` 或 `uvx code-review-graph --version` | `uv tool install code-review-graph` |
| docker（可选） | `command -v docker` | Docker Desktop / Engine |

## 3. 开发依赖与 git hooks

```bash
bash scripts/setup-repo.sh
```

装仓库根 devDeps（eslint / prettier）并挂 git hooks：

```bash
git config core.hooksPath .githooks
```

setup-repo.sh 已包含两步；重复执行幂等。

## 4. 规则预设

技术栈规则由 `nexusops-plugins` 从预设目录加载。首次用本仓 lint 前确认：

```bash
nexusops-plugins config nexusops.preset
nexusops-plugins list -f json
```

预设未装时按预设仓 README 构建并解包到 `~/.nexusops/preset`：

```bash
cd nexusops-claude-plugins-preset
node scripts/setup-toolchain.mjs && node scripts/build-tools.mjs
npm pack
mkdir -p "$HOME/.nexusops/preset"
tar -xzf nexusops-plugins-preset-<版本>.tgz -C "$HOME/.nexusops/preset" --strip-components=1
```

机器级目录就位后 `project.yaml` 写预设名 `nexusops.preset: nexusops`；项目内 vendored 写相对路径，目录不在缺省位置时 `project.local.yaml` 写绝对路径。

## 5. 本机插件启用

本仓开发的插件通过 marketplace 注册。首次在本机使用时按需安装：

```bash
claude plugin install agile@superone-plugins --scope project
claude plugin install project@superone-plugins --scope project
claude plugin install docs@superone-plugins --scope project
claude plugin install worktree@superone-plugins --scope project
claude plugin install observability@superone-plugins --scope user
claude plugin install guardian@superone-plugins --scope user
claude plugin install session@nexusops-plugins --scope user
```

团队插件来自 `superone-plugins` 市场，通用插件来自 `nexusops-plugins` 市场。带 hook 的插件默认项目级启用；跨项目基础设施 `observability`（观测采集）、`guardian`（失败循环与并发写门）与公共市场 `session`（上下文水位与交接）用 `--scope user`。已安装跳过。

## 6. 收尾复核

```bash
bash scripts/setup-repo.sh --check
python3 scripts/check-manifests.py
```

- 报「已就绪」或「仍缺 N 项」；仍缺项逐项给安装命令与影响。
- 网络受限：GitHub 用镜像前缀（如 `https://ghfast.top/`），pip / npm 用团队镜像源。
- 插件、MCP、hook 变更后重启 Claude Code 生效。