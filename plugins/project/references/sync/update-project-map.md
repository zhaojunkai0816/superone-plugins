# update · 项目地图与全局物料对账

> `/project:sync` 的分类对账明细。管 AGENTS.md、CLAUDE.md 退役、路径漂移、可执行运维入口与脚本必要性、项目组件漂移、项目骨架漂移。用户点名 agents、AGENTS、路径、脚本、骨架或组件时读；未点名而下令全量同步时同读。
>
> 先跑 `scan.py --section scripts`（零引用脚本）、`--section docs` 与 `--section links`（死链），机械项以脚本为准；本节判读退役、去重、迁移与骨架语义项。

## AGENTS.md 对账

### 存在性与一致性

先确认根 `AGENTS.md` 是否存在。技术栈与版本（pom.xml、package.json 等）要与 AGENTS.md 写的一致，不一致即漂移。目录结构要与当前代码现状一致，用 Grep 与 Read 核对。

### 结构段对账

- 工作树隔离段：git 项目应含该段。缺了按 [context-template.md](../init/context-template.md)「工作树隔离」段机械补，分支名取 `git branch --show-current`；非 git 项目不补。项目 `.claude/settings.json` 缺 `worktree.baseRef: head` 时机械补，已有不覆盖。
- monorepo 模块清单：「仓库布局」表要与实际模块目录对得上。新模块目录未入表就补行（机械同步，可自动修）；表里列了已删模块就提议清行（用户确认）。新模块确有独有复杂度时，问是否补建模块级 `<module>/AGENTS.md`，默认不建；已存在的模块 AGENTS.md 按本节同法修技术栈与命令漂移，保持 30–60 行的薄版体量。

### 去重对账

- 禁止事项载体：AGENTS.md 的「禁止事项」只留项目特有红线加一行指向项目规则的指针。通用红线指 commit、协作、workflow；产品与业务域红线（如验收门归人、结论带证据）是项目特有，保留。发现通用红线在 AGENTS.md 重复就提议删副本，只留一处。不做「两边对得上」式同步：两处都自动加载，双写就是双份上下文。
- 载体重复：同一规范事实（版本号、命令、约束）同时出现在 AGENTS.md 与 rules、docs 时，按载体分工去重：AGENTS.md 管事实与地图，rules 管机制约束，docs 管细节，只留一处，其他改指针。判据是删掉其中一处后仍能通过指针到达，那处就是重复。
- 同文件内重复：同一命令串或同一事实在 AGENTS.md 内出现两次以上，提议删后出现的那份。高发位置是「本地开发」与「AI 能力边界」两段：「AI 能力边界」只写可部署、可验证的能力入口一句，命令细节归「本地开发」，不重抄。
- 根级真相文档豁免：PRODUCT.md、README.md、DESIGN.md 不在自动加载域，AGENTS.md 对其做项目摘要（定位、核心链路、能力边界）不算双写，因为 AGENTS.md 要能独立开工。只查摘要与代码、配置冲突的事实漂移，不按同义重复处理。

### 修正

用扫到的当前现状修正 AGENTS.md 的过时段落，保持「地图而非手册」体量，约 100–200 行。墓碑句指描述已删或已迁机制的段落与注记（「已退役」「已迁移」「原 X」式），删句改写为现状；判据与豁免同 `docs` 插件 `references/sync/update-docs.md` 的「墓碑句清理」，模板条款见 `references/init/context-template.md` 的「上下文保鲜」段。

## CLAUDE.md 退役对账

根 `CLAUDE.md` 默认不应存在，`AGENTS.md` 是唯一项目指令真相源。Claude Code v2.1.277 起在无 CLAUDE.md 时自动直读 AGENTS.md；`~/.claude/CLAUDE.md` 与 `.claude/rules/` 不参与抢占，照常并行加载。

`CLAUDE.md` 存在即漂移，确认后合并退役：与 AGENTS.md 重复的内容随文件删除；独有的通用内容并入 AGENTS.md 对应段，地图体量守 100–200 行；独有的 Claude Code 专属指令移 `.claude/rules/<主题>.md`。删除后不保留任何形态，@导入版和指向版都不建。旧「markdown 链接指向版」本就从未生效，链接启动时不展开进上下文。不新建 CLAUDE.md。

陷阱：`CLAUDE.local.md` 也会抢占 AGENTS.md 直读，个人本地注记场景建议把「项目说明」设置改为 `claude-md-and-agents-md`，两者兼得，别顺手建 CLAUDE.local.md。直读形态的 AGENTS.md 不触发规则加载遥测，一般无感。

## 路径漂移

跨 memory、docs、AGENTS.md，文档正文引用项目内文件的绝对路径（`/Users/<user>/...` 等本机路径）换机器即死链。Grep 扫描列清单，机械改写为相对项目根，自动修，改前列清单。

仓外参考仓等机器私有信息收口 `project.local.yaml` 的 `nexusops.env` 分节（gitignore，模板 `project.example.yaml`），正文改引 KEY。豁免不入库文件或传参实情：`.mcp.json` command 的 `uvx`、项目路径覆盖、服务器部署路径、sibling 仓机器位置。

## 可执行运维入口对账

扫 AGENTS.md 的「本地开发」与 `.claude/rules/verification-gates.md`：常用操作写成裸命令序列（`mvn`、`pnpm`、`uv run`、`pytest`、`docker compose` 等），或只写「记得先 clean」式口头约定，都列漂移，提议改为脚本入口。

Gate2、Gate4、Gate5 引用的 `scripts/*.sh` 不存在时，补薄脚本或改引用；已有自定义脚本只引用、不覆盖。缺入口时先落 `scripts/<动词>.sh`（起服务、构建、检查、测试），Java 构建脚本内置坏桩防护；用户拒绝生成则保留漂移项，不标同步完成。

## 脚本必要性对账

「可执行运维入口对账」只查该有而缺，存量脚本还要反查是否都还需要，否则零引用脚本越积越多。

- 扫项目根 `scripts/`（及 AGENTS.md「本地开发」段声明的其他脚本目录），逐个收集文件名。
- 引用面核对：AGENTS.md、`.claude/rules/verification-gates.md`、`.git/hooks` 或 `core.hooksPath`、CI 配置（`.github/workflows/`、`.gitlab-ci.yml` 等）、`package.json` scripts、`Makefile`、`docs/` SOP、其他脚本内部调用。任一处命中即视为在用，保留。
- 零引用的列孤儿清单（路径、最后修改时间、推测用途），确认后删；不自动删，脚本可能由人工或外部调度直接调用，判不准标 open item 不动。
- 重复或纯薄包装（同一操作多份脚本、已被 Gate 脚本完全覆盖）提议合并或删除，确认后执行，引用一并改。
- 实现已退役机制的脚本（旧观测采集、旧版本门禁等）连引用清理项一起列，确认后删。
- 模板重拷脚本（`version-gate.sh`、`commit-gate.sh`、`check-ai-signature.sh`）归 [update-integrations.md](update-integrations.md) 的「版本与提交门禁脚本」节做模板比对，不在本类判必要性。
- 只查项目自有脚本，不扫依赖目录与第三方目录。

## 项目组件

项目自己的 `.claude/skills/`、`.claude/commands/`、`.claude/agents/` 是项目 Harness 的一部分。本类只做机械漂移对账，质量审查与分级优化交 `better-project:project-harness`。

- 存在性：三类目录存在才查；目录为空或不存在不报错。
- frontmatter 完整性：skill 要有 `name` 与 `description`；command 要有 `description`，`argument-hint` 与 `allowed-tools` 缺失列为建议；agent 要有 `name` 与 `description`。缺字段机械补空模板并标注，不替用户编造语义。
- 引用接线：组件正文里的 `插件:skill`、`插件:agent`、`插件:command` 指到不存在的组件时列清单；agent frontmatter 的 `skills:` 预载项不存在也列清单。
- reference 可达：skill 从 SKILL.md 链达的 `references/` 文件不存在时列清单；孤儿 reference 只标记，不删。
- 清单一致：项目 README 或 AGENTS.md 列了组件但文件不存在，或反之，改清单或补文件，先列后改。
- 质量判据（description 触发、职责拆分、正文结构、效果证据）不在本类判，交 `better-project:project-harness`。

## 项目骨架漂移（条件）

项目有构建文件或前端部件，但骨架与团队标准漂移（依赖、脚本、配置缺失或落后）时，按 `project:project-scaffold` 的「对账」节对账，三分类处置（缺则补、漂则问、按需则跳），确认后补齐，不覆盖项目自有配置。
