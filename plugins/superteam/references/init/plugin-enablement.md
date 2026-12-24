# 机器私有信息与插件启用（落地机制）

> 说明机器私有值如何命名与落盘，插件如何写项目 `settings.json`、worktree 基线与安装记录。主流程只保留载体表、按栈裁剪表与完成判据。

## 机器私有信息（`project.local.yaml`）

「每台机器不一样」的私有信息（仓外参考仓 / 基座仓绝对路径、账号 / 密码 / 连接信息）收口到 `project.local.yaml`，生成物一律引用 KEY，禁写实际值。

### KEY 命名

- 语义化大写，不加组织 / 品牌前缀。
- 仓外参考仓 → `REPO_<仓库名大写>`。
- 连接信息用应用实际变量名（`DATABASE_URL`、`APP_TIMEZONE`）或服务限定名（`MYSQL_*`）。
- 按归属加限定词，避开通用名（`HOST` / `PORT` / `USER` / `PATH` / `HOME` / `SHELL` / `TZ`）。
- bash 需要时 `nexusops-plugins env` 输出 `KEY=value` 供 eval。
- 机器私有值只进 `project.local.yaml`（gitignore）；团队共享配置进 `project.yaml`（入库）。

### 落盘

1. 产 `project.example.yaml`（copy 完整分节模板）：机器私有 KEY 集随项目变，追加在 `nexusops.env`，不整文件重写。
2. 骨架按同目录 `context-template.md`「project.local.yaml 骨架」节。
3. `nexusops.env` 只放 KEY + 空值 / 占位符，禁真实值。
4. 产 `project.local.yaml`，按实情填实，扫不到的 KEY 留空待用户填。
5. 项目 `.gitignore` 补 `project.local.yaml` 行（缺则补）。
6. 已有 `project.local.yaml` → 只补缺失 KEY 不覆盖。

- 收集信号：盘点发现 workspace 之外的协作仓 → `REPO_*`。
- 连接信息优先用应用实际读取的变量名。
- 旧 KEY `DOC_AUTHOR` → 删除该 KEY 与生成物引用。
- KEY 清单写入装配方案回显（用户可改，改模板同步）。

### project.yaml 落盘（团队共享配置）

钩子只读 `project.yaml`，示例模板不参与运行。只产模板不产配置，抄漏一节 hook 就静默失效。

- 缺则 copy `project.example.yaml.tmpl` 后按装配方案填实；已存在只补缺键，不覆盖已有值。
- 必落键：`project.name`、`rules.provenance.enabled`、`rules.push.protected_branches`、`knowledge.enabled`。
- 按方案补：`preset`、`rules.lint.scan_paths`、`autotest_loop`。
- 完成自检：`validate.py config <项目根>` 退 0（CLI 不可用时跳过并提示）。

### 规则预设声明（确认启用后执行）

- 预设名（推荐）：
  - 预设解包到机器级 `~/.nexusops/preset`（单套扁平，`preset.json` 在目录根）。
  - `project.yaml` 顶层写 `nexusops.preset: nexusops`（预设名 = manifest `name`）。
  - 一次解包多项目复用；`NEXUSOPS_PRESET_HOME` 可覆盖搜索目录。
- 项目内 vendored（按项目 pin 版本用）：
  - 预设解包到项目目录（如 `.nexusops/preset`）。
  - `project.yaml` 顶层写 `nexusops.preset: .nexusops/preset`。
  - 该目录按项目实际决定入库或 gitignore。
- 校验：
  - `nexusops-plugins list -f json` 能加载预设才算完成。
  - 失败如实告知安装步骤，不静默当未配置。

旧载体（`workspace.local`、`workspace.example`、`settings.local.json`）由 `/superteam:project-sync` 迁移。

## 插件启用（项目级，按栈裁剪，默认不全家桶）

带 hook 的插件默认项目级启用：用户级全局开会让 hook 在所有项目的每次编辑、Bash、Stop 触发。例外只有跨项目基础设施 `observability`（观测采集）与 `guardian`（运行时守护与上下文水位），它们用户级常开。

| 项 | 做法 |
| --- | --- |
| 项目 settings | python3 最小 merge 写 `.claude/settings.json`：补 `extraKnownMarketplaces.nexusops-plugins` 与 `extraKnownMarketplaces.nexusops-team-plugins`（git 源 `ref: dev`）与 `enabledPlugins` 子集（插件 ID 按所属市场：团队插件 `@nexusops-team-plugins`，通用插件 `@nexusops-plugins`）；round-trip 失败还原不落盘，已有条目只补不改，`permissions.allow` 不动 |
| worktree 基线 | git 项目同一 merge 补 `"worktree": { "baseRef": "head" }`；缺则补、已有不覆盖；从当前本地分支最新提交派生 |
| 安装 | 读本机 `~/.claude/plugins/installed_plugins.json`；缺失由主会话 `claude plugin install <id>@<所属市场> --scope project`（团队插件 `@nexusops-team-plugins`，通用插件 `@nexusops-plugins`） 补装，scope=user 或已装跳过，失败如实提示、重启生效 |
| 全新机器 | committed 声明不触发新机器拉取；队友先手装一次 `harness` 才能跑本 skill，安装命令见 project-workspace 的「插件补齐」步骤 |
| 其他 | MCP 仍按需 `.mcp.json` 不强制全队 |

完成判据：五项落盘或如实注明跳过原因（`project.yaml` / `project.example.yaml` / `project.local.yaml` / `.gitignore` 行 / `settings.json`），`validate.py config` 退 0。
