# 插件开发规范（清单 / 配置 / 提交）

## 动作授权（红线）

- 默认只改工作区文件：不 commit、不 merge、不 push、不跑 `release-plugins.sh`、不切 / 删分支。
- commit、发版、合并、push 仅在用户明确要求时执行；执行前先列出将提交 / 推送的文件与目标分支。
- 「提交规范」只写获授权后的做法，不是默认动作。

## 清单同步（marketplace + 插件目录）

- 自研插件放 `plugins/<name>/`，第三方收录放 `external_plugins/<name>/`（带 `upstream.json`）；两处都在 `marketplace.json` 的 `plugins[]` 登记（`name` / `source` / `description` / `version`）。
- `plugin.json` 与 `marketplace.json` 对应项的 `name` / `version` / `description` 逐字一致；插件名 kebab-case，唯一、小写连字符。
- 删插件必须同步删 marketplace 注册项。
- 改名或删除插件、skill、agent、command 必须清掉连坐指针：`.claude/settings.json` 与用户级 `enabledPlugins` 键、脚本路径、规则与文档指针、被取代的 ADR；节号指针写「文件名 + 节名」。
- 改版本号按 name 定位条目改，禁盲替换字符串。

## 配置载体

- 插件可配置行为全部项目级、工具中立：只走 `project.yaml`（共享，入库）/ `project.local.yaml`（机器私有，gitignore）/ `project.example.yaml`（模板，入库），顶层 `nexusops:` 分节；字段表唯一真相源是 `project.example.yaml`。
- 工具原生 / 外部服务载体（MCP 的 `.mcp.json`、数据库连接等）不纳入统一，由各工具自管。
- 项目配置统一由 `nexusops-plugins` CLI 解析并深合并；bash hook 不解析 YAML（`source` / sed / awk 红线），hook 只做哑启动器调 CLI。
- shell 取值只走 `nexusops-plugins env`（展平 `nexusops.env` 供 `eval`）或 `nexusops-plugins config <点分路径>`。
- 可执行文件覆盖名 `NEXUSOPS_RULES_BIN` / `NEXUSOPS_HOST_BIN` 是稳定契约，不改名。
- 分节含 `enabled`：`true` 启用，缺省 / `false` 静默跳过；YAML 语法错工具如实报，hook 按失败静默。
- 禁另建 `.claude/<plugin>.yaml`、`project.local`（KEY=value）、插件私有环境变量；不建用户级自造配置文件（`~/.claude/nexusops.*`），用户级只用官方 settings。
- 禁 frontmatter 配置；禁 committed `.mcp.json` / 配置模板写绝对路径或明文 token。
- `project.yaml` 纯 YAML、无 `---` 包裹；键名 snake_case；数组深合并时整体替换、不拼接。`project.local.yaml` 与 `project.yaml` 同结构，深合并覆盖（local 优先），缺文件是无覆盖。`project.example.yaml` 只放占位符 / 空值，禁真实凭据。
- 规则豁免唯一载体 `nexusops.exemptions`：优先 `exemptions.ignore`（规则 ID + 路径 glob + reason）；docs check、`nexusops-plugins lint` 读同一份，各消费方只消费本域规则，异域静默跳过。
- 凭据只放 `project.local.yaml` 或插件 `userConfig`（`sensitive: true` 进安全存储）；禁进 git，文档用占位符。

## 提交规范（获授权后）

- **发版即一次提交**：内容 + 版本同一提交；收录插件不手工发版。
- **主工作区直接改**：本仓默认直接在 `dev` 分支修改与提交（`project.yaml` 的 `GUARDIAN_MAIN_CHECKOUT_MODE: off`）；需要并行隔离时再派生 worktree，并在 worktree 里 `git add` + `release-plugins.sh`。
- **提交硬门**：`.githooks/` 经 `core.hooksPath` 挂载（装机见 `scripts/setup-repo.sh`）；禁绕过；CLI 缺失直接拦提交，不放行。
- **脚本纪律**：`.mjs` 文件头职责注释 + 导出函数 JSDoc 带 `@param` / `@returns`；hook 日志写入走 `nexusops-host` CLI，插件侧禁带 hook-log 库副本；`nexusops-host.sh` 通用 launcher 复制件与 java canonical 逐字一致。

## 校验与产出落点

- 动过插件脚本（.mjs / .py / .sh）或 `.githooks/`：须通过 `bash scripts/lint-repo.sh`。
- 动过 `docs/` 知识文档：须 `nexusops-knowledge docs check` 零 ERROR。
- 新写 / 大改的 skill、command、agent：过 `python3 plugins/better-harness/scripts/component-check/check.py <目标>` 零 ERROR；存量按反模式十九「顺手收」，不要求一次清零。
- 报告进 `.claude/reports/<插件>/`（整根 gitignore），项目日志进 `.claude/logs/<来源>/`；工作空间与工具原生目录不搬。

## 红线

- 禁用户级自造配置文件；禁依赖某一家工具的 settings 注入读配置。
- 禁凭据进插件 git 仓库或 tracked 文件。
- 禁 bash hook 解析 YAML；禁配置用 frontmatter。
- 禁脚本因配置缺失 / 格式错报错或阻塞 Claude（hook 失败静默；工具脚本如实报并给排查方向）。
- 禁删插件目录（`plugins/<name>/` 或 `external_plugins/<name>/`）不同步清 marketplace 注册项。
- 禁带 hook 的插件（hook 型 / mod 型）用户级全局默认启用（例外：`observability` / `guardian`）。
