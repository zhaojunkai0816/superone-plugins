---
paths:
  - "plugins/**"
  - "external_plugins/**"
  - "scripts/**"
  - ".githooks/**"
  - "marketplace.json"
  - ".claude-plugin/**"
  - "**/*.sh"
  - "**/*.py"
  - "**/*.mjs"
---

# 插件编写团队约束

> 通用结构以官方 `plugin-dev` 为准；与本文件冲突时以本文件为准。

## 形态与选型

模式匹配 / bash 能做 → hook 型；纯手动入口 → command 型；LLM 语义、需被 agent 或流程加载 → skill 型；工具 / 服务读写 → CLI 型（skill + `scripts/`，不注册 MCP）；进程内事件 / 界面 / 交互确认 / 遥测 → mod 型；兼有则混合。

- 禁插件自带常驻 MCP server；唯一例外是项目 `.mcp.json` opt-in 的 CRG 读取端。
- 禁 npm 包式结构；mod 型只配纯 `tsconfig.json` 供编辑器检查。
- CLI 型 skill 开头 `command -v <tool>` 前置检查，缺失给安装指引，不静默跳过、不伪造结果。
- 连接信息从项目配置载体读取，不进仓库；需要 MCP 的用户按上游文档自行在项目 `.mcp.json` 配置，插件 README 指路。

## hook 型团队约束

- `hooks/hooks.json` 引脚本用 shell 形式，`${CLAUDE_PLUGIN_ROOT}` 双引号包路径，禁绝对路径；Windows 加 `"shell": "bash"` + `"onFailure": "continue"`。
- 工具事件（PreToolUse / PostToolUse / PostToolUseFailure）的 matcher 覆盖 Bash 命令的必须带 PowerShell。`if` 按工具限定，Bash / PowerShell 拆两组各写各的。
- 解释器走解析链：`command -v python3 || python || py` 后逐个 `--version` 探测，禁硬编码单名；stdin JSON 的路径反斜杠归一正斜杠再用。
- lint 规则实现与文档收编独立仓 nexusops-plugins-cli，本仓只留 hook 装配（薄启动器只做解释器解析）与消费入口；新增规则在 CLI 仓走「skill 文档化 → 实现 + 规则文档 + 测试 → 消费侧登记」；规则 ID 全局唯一 `<stack>-<规则名>`。
- 不重复 L2 工具链：格式化 / 通用 lint 归项目 Gate，度量（crapper / mutator / dryer）归 `code-quality:quality-metrics`。
- hook 包装器预检分支与引擎检查一一对应；每条 hook 行为配一条经过包装器的用例（喂 payload 给 `.sh`，断言退出码）。

## 脚本规范（语言选型与跨平台）

### 语言选型（shell / Python / Node）

- **shell（bash）**：入口编排、环境探测、命令分发、短管道、零依赖启动。
- **Python**：解析 JSON / YAML / TOML、规则引擎、结构化输出、复杂分支、需要单测的逻辑。
- **Node / TypeScript**：已属 JS 生态或 mod 形态。
- 判据：纯转发、几十行以内的编排归 shell；出现数据解析、状态机、报告结构归 Python；不要为风格统一重写薄包装。
- **禁**shell 内嵌大段 Python heredoc 或复杂 jq 表达式——直接落 `scripts/*.py`。
- **禁**Python 只做 `subprocess.run` 转发。
- **禁**shell 解析 YAML。

### 跨平台（Linux / macOS / Windows Git Bash）

- Windows 统一走 Git Bash；shebang `#!/usr/bin/env bash`；仓库 `.gitattributes` 强制 `.sh` / `.py` / `.githooks/*` 用 LF。
- **禁 GNU / Linux 专属**：`readlink -f`、`realpath`、`stat -c`、`date -d`、`grep -P`、`xargs -r`、`/dev/tcp`。`sed -i` 在 macOS 需 `-i ''`，优先临时文件或 `python3`。
- **禁 bash 4+ 特性**（macOS 自带 bash 3.2）：关联数组 `declare -A`、`${var,,}` / `${var^^}`、`mapfile` / `readarray`、`globstar`。
- **解释器解析链**：`python3 → python → py`，逐个 `--version` 探测（跳过 WindowsApps 商店 stub）；**禁**硬编码单名。
- **路径**：脚本自定位用 `ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"`；临时目录用 `mktemp -d`；stdin JSON 的 Windows 反斜杠归一正斜杠后再用。
- **平台缺能力优雅跳过**：`pgrep` / `kill -STOP` 在 Windows 没有——无该能力时跳过并说明，不报错中断。
- Python / Node 脚本用各自路径库（`pathlib` / `node:path`），不拼 `/`，不假设 POSIX。

### 脚本入口与契约

- 确定性、反复调用的操作（起服务 / 构建 / 检查 / 测试 / 预检 / 部署）必须有脚本入口；文档只写入口 + 参数 + 退出码。
- 脚本说明写明用途、输入、输出、前提、退出状态和副作用；给真实命令与执行目录，区分只读检查与会改文件的命令；破坏数据的操作写保护与恢复方式。
- 落 `scripts/` 或项目既有 `deploy/`；已有自定义脚本只引用、不覆盖。
- 非交互、幂等、`set -euo pipefail`（hook 脚本按失败静默规则另算）、`-h/--help`、退出码 `0/1/2`。
- 真实执行并自证（构建校验产物、起服务探活），不静默成功。
- **AI 可调工具的输出契约**（插件 CLI / 脚本由模型调用，接口按 Describe / Argument / Result 设计）：
  - **参数**：单工具 3–5 个，扁平基础类型 + enum 锁取值；租户、凭据、分页默认值等宿主已知信息由代码注入，不进参数让模型猜。
  - **返回**：只给决策字段（行号、总数、路径、状态）；大结果落文件，返回路径与摘要，不原样回灌后端全量字段。
  - **报错**：结构化错误码 + 回显关键入参 + 一行 `hint`（下一步怎么改）；禁裸堆栈和光秃秃的 `500 Error`。
  - 同一契约适用于 hook 的 deny reason / `additionalContext` 与 agent 工具：先说人话结论，再给下一步。

### 验证

- 仓库脚本须过 `bash scripts/check-repo.sh` 的 `bash -n` + 跨平台扫描（CRLF / GNU-only / bash 4+ 模式）。
- 新增脚本须在本机（macOS / Linux）跑通；Windows 侧按本文件 Git Bash / PowerShell 降级规则处理，禁在脚本里写两套平台逻辑。

## mod 型团队约束

- `hooks/hooks.json` 的 `"modules": ["./<entry>.ts"]` + 入口 `export function register(on)` + `tests/*.test.ts`，可与 settings hooks 的 `hooks` 键共存。
- observe 型必须 `next(e)` 直通 + `.catch` fail-open；全程 try/catch，UI 状态静默清理，禁阻塞事件链。
- 遥测 hook 必须 `{ to: 'collector' }` matcher；`$` 只能传给模块顶层声明的函数。
- README 注明版本基线（CLI v2.1.287+ / Desktop v2.1.286+ / VS Code v2.1.299+）；改完 `claude plugin test` 全绿。

## skill / command 团队约束

- skill frontmatter：`name` / `description` / `allowed-tools`，可选 `argument-hint`（只写人话示例，禁开关语法）。
- 可见性：用户会主动敲 `/` 的留可调；Claude 写代码时该自动引用的设 `user-invocable: false`。
- skill 不自带知识副本：项目规则真相源在项目 `.claude/rules/`，只写流程指令。
- 插件根 `references/` 只放 ≥2 个 skill 共读的契约 / 口径文件；单消费者配方下沉该 skill 自己的 `references/`。
- `references/` 只放按需读进上下文的文档；模型不读、由脚本复制或写进产物的模板、图片、样板代码与配置放 `assets/`。跨 skill / 跨 command 共享的资产放插件根 `assets/`，单消费者资产下沉该 skill 的 `assets/`。
- command frontmatter：`description` / `argument-hint` / `allowed-tools`，文件名即命令名；调用形态 = 命令 + 一段自由描述，`$ARGUMENTS` 当自由文本，禁 `--flag` 语法。
- 多阶段 command 正文要求 TodoWrite 进度跟踪；编排类 command 开工预告人工决策点与重操作预估量，收尾给可直接粘贴的下一步命令；AskUserQuestion 单次 ≤4 题，headless 取默认并记 open items。
- 随命令分发的参考文档放插件根 `references/`，随命令产出或由脚本复制的资产放插件根 `assets/`；两者都不放 `commands/` 子目录（会被解析成命名空间命令）。

## 第三方收录

- 一个第三方 skill = 一个独立插件（`external_plugins/<上游 skill 名>/`）；上游 skill 名单独看不出所属生态时加生态前缀（如 `shadcn-migrate-radix-to-base`，`upstream.json` 的 `name` 同步）；同仓库 skill 家族用 `skills_root: true` 全家收录；`skills/` 内禁混装自研。
- 非 skill 数据 / 资产库用 `target` 声明插件内落点，`exclude` / `flatten_files` 做机械变换。
- 收录 = 整目录原样拷贝，内容禁改；适配只走 `upstream.json` 的 `replacements` 或插件层（plugin.json / README / 插件级 hooks），禁手改 skill 目录内文件又不登记。
- 可见性默认保持上游原样，禁自作主张加 `user-invocable` 等字段。
- `upstream.json` 必备：`upstream_repo` / `upstream_ref` / `upstream_path` / `vendored_sha`（path 级）/ `vendored_date` / `copy_extra`（LICENSE 必收）/ `replacements`。
- 上游同步只用 `scripts/sync-external-plugins.py`（check / update / diff），禁手工下载覆盖；更新后 bump + marketplace 逐字同步。
- `author` 署上游作者（附 URL），LICENSE 随目录保留；README + plugin.json description 写明管什么、与哪些自研插件分工。

## 上下文注入预算

- hook 单次注入 ≤20 行 / 2000 字符，只放结论与下一步；超限落 `.claude/logs/<来源>/`，注入只留路径与摘要；同一事实一次会话只完整注入一次，重复触发补一行状态。
- skill / command 读长日志、截图、DOM 只带回结论与路径；工具输出先截断，全文落文件按需读。

## 失败静默（硬约束）

hook 脚本绝不阻塞 Claude：`set -uo pipefail` + `|| true` 兜底 + stderr 重定向；配置 / 凭据缺失、失败、超时一律静默 exit 0；curl 加 `--max-time`。

## 红线（团队特有）

- 禁 hook command 写死绝对路径；禁 hook / mod 阻塞事件链。
- 禁 frontmatter 列表用内联数组。
- 脚本 / CLI 判定行只用两类徽章：结论 `[PASS]` / `[WARN]` / `[FAIL]`，发现 `[ERROR]` / `[WARN]`；说明行不戴徽章，用语义前缀；表格状态项用对齐状态列（`PASS` / `FAIL` / `WARN` / `NOTE`）。禁 `[INFO]` 徽章、emoji 与对勾 / 叉号 / 三角。
- 禁第三方收录插件手改上游内容或手工下载覆盖（只走 `sync-external-plugins.py` + `replacements`）。
- 禁栈 / UI / 测试插件把 Gate 编号写进正文：门禁理论只属 `better-harness:better-architecture` 与 `superteam:project-scaffold`，其他插件用通用语义（编译门、lint 门、单测门、接口门）。
- 禁为兼容性在脚本里写两套平台分支——优先可移植写法；确需分叉才用 `uname` 检测，并只分叉必要的一行。
- 禁脚本硬编码绝对路径——用 `${CLAUDE_PLUGIN_ROOT}` 或脚本自定位。
- 禁提交 CRLF 的 `.sh` / `.py` / `.githooks/*`。
- 禁把解析 / 规则逻辑塞进 shell——按「语言选型」落 `scripts/*.py`。
- 语料类改动先在单个组件上实测（重启后看 `/` 菜单与触发），再铺开。
- 改动的 rules 只留判定句与红线；完整判例与条件性细节下沉 references 或 docs。
