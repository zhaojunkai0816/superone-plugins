# update · memory 与学习沉淀对账

> `/superteam:project-sync` 的分类对账明细。管 memory 位置与索引对账、学习沉淀三态回写。用户点名 memory、记忆或学习沉淀时读；未点名而下令全量同步时同读。
>
> 先跑 `scan.py --section memory` 拿机械清单（gitignore 两行、索引孤儿与悬空），本节只判读语义项：过时、归属漂移、三态处置。

## memory 位置约定

统一标准，漂移即错位：

- 正文放 `.claude/memory/<name>.md`，一条一文件，frontmatter 带 `name`、`description` 与 `metadata.type`。
- 索引放仓库根 `MEMORY.md`。两者都 gitignore，不进 git、不团队共享。
- 新建走 `nexusops-knowledge memory new --slug <kebab> --description <摘要> --type <类型>`，自动补索引；校验跑 `nexusops-knowledge memory check`。
- 团队级知识落 rules 或 docs，不进 memory。
- `.gitignore` 必含 `.claude/memory/` 与 `MEMORY.md` 两行。
- 不写全局 `~/.claude/projects/.../memory/`：那是 harness 默认位置，本项目收在项目目录内，同样只在本机。
- 约定真相源在项目 `AGENTS.md` 的「记忆」段，不在此复制。

## memory 漂移检测

### 确定性对账（先跑 CLI）

- `.gitignore` 缺行时机械补两行，属自动修。
- 索引对账先跑 `nexusops-knowledge memory check` 拿确定性清单，再人工处置。孤儿正文（`.claude/memory/` 有文件而根索引无对应行）补索引或删正文；悬空索引（索引指向不存在的正文）删索引行或补正文。
- 过时 memory 用 `nexusops-knowledge freshness` 判（对象轴，确定性）。判定规则是引用源文件在条目落定后改过即 possibly_stale，memory 作为 gitignore 例外显式纳入。处置先核对当前代码再修：过时就修正或删除，不保留「已知错误」的历史 memory，并同步根索引。

### 位置与残留

- `MEMORY.md` 在 `.claude/memory/` 下而非仓库根时，迁移为根索引加正文目录，属自动修。
- `.claude/agent-memory/` 等其他 memory 目录迁移到 `.claude/memory/` 后删除；空目录直接删，非空列清单确认。
- 正文缺 `name`、`description` 或 `metadata.type` 任一，标记补齐，属自动修。

### 归属漂移

- 团队知识误入 memory：条目命中知识库准入三判据时列迁移清单，用户确认后搬归属载体（known-bad-patterns、docs ADR 或 domain），memory 留 reference 指针或删。

## memory 修正动作

自动修包括补 frontmatter、索引对账、位置漂移迁移、`.gitignore` 补行、合并或删孤儿。团队知识误入的迁移属确认后落盘。

## self-improving 学习沉淀对账

学习类条目（memory 学习事件与 rules 反例）按三态对账。学习事件的定义见 `superteam:self-improving` 的「五类学习事件」节。

### 三态处置

- 停用（过时）：条目引用的 `file:line`、命令或路径已变（用 Grep 核对当前代码），以现状为准修正或删除，同步索引。
- 降权（存疑）：条目曾被命中但用户再次纠正或不适用，标注存疑并修订 description 边界。不直接删，失败本身是知识。

### 固化建议

同类沉淀出现三次以上仍未固化时列固化候选：知识型提炼进 rules 自动加载层（known-bad-patterns 红线或 verification-gates 检查项）；操作型（重复多步流程）固化项目 skill（`.claude/skills/`，语义流程）或 hook（`.claude/settings.json`，确定性检查）；判定跨项目通用的提议进插件库，以 skill 形态为主，只提议并给迁移草稿。

### 固化效果对账

- 固化 skill 的效果用全局观测台账 `~/.nexusops/observation/events.log` 的 skill 事件拿触发证据。同类任务仍次次手写不走，就修 description 触发词与范围，或降级回 memory。
- 草稿期转正：带 `disable-model-invocation: true` 的固化 skill 属草稿区（见 `superteam:self-improving` 的 `references/solidify.md`「操作型重复流程的固化」节），用台账拿显式调用证据。同类任务验证有效就提议转正，去 flag、用户确认后进生效区；草稿期零调用零需要就提议撤回，降级回 memory 条目，不占 skill 位。
- outcome 存疑候选：观测台账 outcome 事件（self-improving 收尾自报）按 disputed 判据（failure 两次以上且 success 为零且跨两个以上会话）命中时，并入三态对账清单。观测只列清单，报告侧见 `superteam:observation` 的「outcome 信号」。
- 高成本零证据的项目级 harness 资产（rules 常驻字节大或项目 skill 长期零触发）建议加载 `better-project:project-harness` 做质量审查与分级优化。本命令不做效果实验，只管保鲜对账。

## self-improving 修正动作

三态处置与固化建议全部列清单，用户确认后落盘，沿 rules 确认红线执行。索引对账随 memory 类走。
