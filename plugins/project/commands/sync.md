---
description: "团队项目标准增量同步（手动触发）：幂等对账 memory / rules / docs / AGENTS.md / skills / commands / agents / 运维脚本 / 退役契约与学习沉淀"
argument-hint: "<同步范围，如：只同步 memory；可省略，默认全量>"
allowed-tools: Read, Glob, Grep, Bash, Write, Edit, Skill, Agent, TodoWrite, AskUserQuestion
---

# /project:sync —— 团队标准增量同步

> Windows 提示：文中 `python3` 命令按 `python3 → python → py` 择一执行（Windows 无 `python3` 常名）。

项目演进后，项目物料（memory / rules / docs / AGENTS.md / 项目 skills、commands、agents）会漂移、过时、组织散乱。本命令幂等增量同步：比对现状只补差、修漂移，已对齐的跳过（冷启动全量建骨架用 `/project:new`）。

设计判定加载 `better-project:project-harness`（MANDATORY）；同步执行步骤、分类明细与产物落点在本命令。门禁、rules 填实、模板与同步口径的明细在 `${CLAUDE_PLUGIN_ROOT}/references/sync/`，本命令只做执行与对账编排。

## 开工约定

- 进度跟踪：用 TodoWrite 按「第 0 步 → 扫现状 → 列清单 → 修正 → 输出」建任务清单，进入置 in_progress、完成置 completed。
- 交互约定：开跑先预告人工决策点（第 0 步机械迁移直接落盘；MCP 删项与 rules 语义修改前必经用户确认）。
  - 收尾必给「下一步建议」（项目级 Harness 的质量审查与分级优化加载 `better-project:project-harness`：update 只管保鲜，不承担质量优化），可直接粘贴 + 一行理由。

## 输入解析（不设参数语法）

把 `$ARGUMENTS` 当自由文本理解，不解析开关：

- 范围：用户点名类别（如「只同步 memory」「先看 docs」）就只扫这些；没说按全量。
- 只看报告：用户说「先看报告/别改」时只出清单不写盘；否则按各步纪律落盘。
- 语义评审：每次执行，不设开关，不询问是否执行；只对变更文档做，只列清单不自动改。
- 类别或是否写盘说不清 → AskUserQuestion 问一次（单次最多 4 题，超了分多次问）。

## 不做（转交）

- 首次冷启动建上下文骨架 → `/project:new`；本命令只做已初始化项目的增量同步。
- 文档生命周期治理 → `/docs:knowledge curate`。
- 项目级 Harness 质量审查与分级优化 → 加载 `better-project:project-harness`；插件级审计与优化 → `/better-harness:audit`、`/better-harness:optimize`。

## 门控与失败

- 修正结果三态：修正并复验通过记 `PASS`；修正失败记 `FAIL(原因)`，修复后重跑该项；按范围或用户要求跳过记 `SKIP(原因)`，报告列明，不算通过。
- 同一项返工上限 2 轮，超限列入未处理项并停下问用户，不无限重试。
- 停下问人的条件：MCP 条目移除、rules 语义修改（逐项确认才落盘）；旧私有配置文件删除两道门任一不过（见第 0 步「旧机器私有配置收口」节），停下报告不删源文件；范围变化。
- 用户要只看报告时全程只列清单不写盘。

## 三类文件区分（不互搬）

- 消费者项目上下文：项目根 `AGENTS.md` / `MEMORY.md` / `docs`、项目 `.claude/memory/` / `.claude/skills/` / `.claude/commands/` / `.claude/agents/`、`.claude/commands/project-workspace.md`。项目自己真实在用，update 做漂移检测 + 修正。
- 消费者项目机制 rules：项目 `.claude/rules/`（三份基础机制规则 + 选装 `versioning`）。
  - 增量同步加新、移除过时与合并重复，每项修改前先经用户确认。
- project 插件自带 reference：`plugins/project/skills/*/SKILL.md`、各 skill `references/` 与 `references/` 下的 command 执行明细，以及 README，属跨项目方法论骨架。
  - 归插件仓维护，不在消费项目修改，见「插件自身 reference」节。
- 红线：插件 reference 不复制全文当项目 rules；项目 rules 不被 update 自动改语义。

## 第 0 步：强制迁移（每次必跑）

先跑探针，全部零命中时输出「无需迁移」并进入下一步，不逐小节扫：

- `.mcp.json*` 没有退役 server 名。
- 项目根没有 `workspace.*`、旧 `project.local`、`.claude/nexusops-plugins.yaml`、`.claude/ainmm-knowledge.yaml`；`.claude/settings.local.json` 无 `env` 段。
- AGENTS.md / docs / rules 没有旧载体引用；`.gitignore` 已排除 `project.local.yaml` 与 `.mcp.json`。
- `project.example.yaml` 与 `.mcp.json.example` 在位。

用户说「只看不动」时本步只报告不写盘。

### 退役 MCP 条目

- 读 `.mcp.json` / `.mcp.json.example`，列出 `mcpServers` 下的 `antd` / `docker` / `mysql` / `yuque` / `chrome-devtools` 清单。
- 用户确认后删除，删除前备份 `.mcp.json` 为 `.mcp.json.bak`；只看报告时只列不删。
- 保留自定义 server；JSON round-trip 校验失败还原不落盘。

### 旧机器私有配置收口 project.local.yaml

- 迁移来源：项目根旧 `workspace.local` / `workspace.example` / `workspace.local.example` / 旧 `project.local`（无 `.yaml` 后缀的 KEY=value）。
  - 另含旧 `.claude/settings.local.json` 的 `env` 约定 KEY（`MYSQL_*`、项目私有 KEY）。
- 解析后合并进 `project.local.yaml` 的 `nexusops.env`：已有 KEY 不覆盖，冲突列清单。
  - 删除旧文件前过两道门：旧文件每个非空 KEY 在 `project.local.yaml` 有对应行（冲突项除外），且文件可解析；任一不过停下报告，不删源文件。通过后先把旧文件拷为 `<旧文件>.bak` 再删。
- 带组织前缀的生成 KEY 去前缀改名：`<旧前缀>_REPO_<仓库名大写>` → `REPO_<仓库名大写>`，同步改生成物里的引用。
- `DOC_AUTHOR`（含带前缀变体）不再使用 → 从两份 yaml 删除并清理生成物引用。
- 工具自有 KEY（`NEXUSOPS_RULES_BIN` 等）原样保留。
- 删除旧 `workspace.*` 与旧 `project.local`（无 `.yaml` 后缀），保留新 `project.local.yaml`。
  - `.claude/settings.local.json` 只留权限条目（移除写入的 env）；`.gitignore` 补 `project.local.yaml`。

### 生成与刷新模板

- `project.example.yaml`（完整分节模板，`nexusops.env` 只放 KEY + 空值/占位符，禁真实值）与 `.mcp.json.example`（标准命令与占位符）写 git 可见位置。
- 旧 `.claude/nexusops-plugins.yaml` / `.claude/ainmm-knowledge.yaml` → 分别迁 `project.yaml` 的 `nexusops.rules` / `nexusops.knowledge` 后删旧文件。
- `.gitignore` 排除 `project.local.yaml`、`.mcp.json`。
- MCP 本地 ↔ 模板对账：比对 `.mcp.json`（gitignore）与 `.mcp.json.example` 的 server 名和 command 形态。
  - example 只放标准命令与占位符（禁真实凭据/绝对路径）；本地多出且团队需要则补占位符版，否则省略并在 README 说明。

### 文档引用迁移

- AGENTS.md / docs / rules 里 `workspace.local` / 旧 `project.local`（无 `.yaml` 后缀）机械改为 `project.local.yaml`，`workspace.example` 改为 `project.example.yaml`。
- `.claude/settings.local.json` 的 env 引用改为 `project.local.yaml`。
- 绝对路径引用按 `${CLAUDE_PLUGIN_ROOT}/references/sync/update-project-map.md`（[update-project-map.md](${CLAUDE_PLUGIN_ROOT}/references/sync/update-project-map.md)）的「路径漂移」节改相对或 KEY。

### 第 0 步输出

列「删除的 MCP 条目 / 迁移的 KEY / 改写的文档引用 / 保留项」。本步以机械迁移为主，直接落盘并列清单；MCP 条目移除先列清单并确认。

## 扫机械项（脚本优先）

先跑确定性扫描，机械项不逐条人工重扫：

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/scan.py" --root <项目根> --format json
```

九节输出里，`warn` 与 `missing` 进漂移清单，`unknown` 标未验（CLI 不可用）。需要常驻上下文与配置面的深审时委派 `better-project:context-auditor`；需要完整资产清单、成本榜与使用证据时委派 `better-project:scanner`（底稿只作候选）。config、memory、rules、scripts、docs、hooks、version、links、xref 的机械判据以脚本输出为准；语义项（过时、归属漂移、双真相源、墓碑、迁移裁定）仍按分类明细判读，脚本判不了的才读正文。

## 扫现状：按类别读分类明细

分类明细位于 `${CLAUDE_PLUGIN_ROOT}/references/sync/`（`${CLAUDE_PLUGIN_ROOT}` 不可用时 Glob 定位 `**/project/references/sync/update-*.md`），docs 分类明细在 `docs` 插件 `references/sync/update-docs.md`；每份只承载一类工作流。用户点名类别就读对应份；未点名全量同步则逐份读。只看报告时扫完即止，进入「列漂移清单」。

| 类别 | 读哪份 | 管什么 |
| --- | --- | --- |
| memory / 学习沉淀 | [update-memory.md](${CLAUDE_PLUGIN_ROOT}/references/sync/update-memory.md) | memory 索引与学习沉淀 |
| rules | [update-rules.md](${CLAUDE_PLUGIN_ROOT}/references/sync/update-rules.md) | rules 增量与退役契约（必跑） |
| docs | `docs` 插件 `references/sync/update-docs.md`（Glob 定位 `**/docs/references/sync/update-docs.md`） | 结构、保鲜、文头、spec、过程产物 |
| 观测 / workspace / 配置 | [update-integrations.md](${CLAUDE_PLUGIN_ROOT}/references/sync/update-integrations.md) | 观测、配置分节、workspace 命令 |
| agents / 路径 / 脚本 / 骨架 / 项目组件 | [update-project-map.md](${CLAUDE_PLUGIN_ROOT}/references/sync/update-project-map.md) | 项目地图与项目组件的机械漂移 |
| plugin-refs | 正文「插件自身 reference」节 | 插件缓存只读纪律与改进候选 |

## 插件自身 reference（plugin-refs）

- 插件自身 SKILL / command / README 的一致性归插件仓维护流程，不在消费项目 update 范围。
- 消费项目只维护本项目上下文物料；发现插件文档与实际行为不符 → 记录为插件改进候选，交插件仓处理。
- 不修改已安装插件缓存；升级会覆盖，且会污染其他项目。

## 列漂移清单

先输出「发现什么过时/错位/孤儿/失效链接」。用户说只看报告 → 到此为止不写盘。

## 修正（默认写盘）

处置三档，各分类明细的修正动作已标档位：

- 自动修 = 机械一致性，直接写。
- 确认后落盘 = 动语义或项目真相源，逐项问。
- 只列清单 = 规范语义供人工定，不改。

## 输出

先一句结论（哪些物料已同步、哪些需要用户确认），再按类别给变更清单，最后列未处理项与下一步。用户可见文本不出现内部代号（规则 ID、脚本名、环境变量），需要指代时换成结果语言。

输出示例：

```
改了：强制迁移（删 MCP 条目 3 个 / workspace.local 3 个 KEY 并入 project.local.yaml）、memory 索引对账（补 2 条/删 1 孤儿）、AGENTS.md 技术栈段
收敛：CLAUDE.md 已合并退役（独有内容并入 AGENTS.md/rules 后删除）
建议人工确认：verification-gates 的 Gate4 命令可能过时（项目已换构建工具）
下一步：跑 /better-project:ainmm-guide 让 AI 重新评估成熟度（看同步后分数变化）
```

## 红线

- 强制迁移以机械项为主，直接落盘并列清单；机械项不适用「rules 修改需确认」。MCP 条目移除先列清单并确认，删除前备份。
- 用户要只看报告时先给报告，不写盘。
- **改项目 `.claude/rules/` 前必须用户确认**：可加新 / 移除过时 / 合并重复，每项确认才落盘，不自动改、不臆造。rules 是项目自定真相源，update 只提议。
- 不修改已安装插件缓存；发现插件文档与实际行为不符只记改进候选，交插件仓处理。
- 不改源码：只维护上下文物料。
- 语义评审每次必跑，不设开关；只提议不自动改，findings 全列清单交用户确认。
  - 业务意图回源已确认知识（`confirmed`），不从代码反推；不做多跳引用遍历（只认一跳）。
- **不删第三方 docs/ 目录**（`.gitignore` 排除的）。
- 失败不阻塞：扫不到就跳过、留建议，不报错中断。
