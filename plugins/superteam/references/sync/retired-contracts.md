# 退役契约登记表

> 旧契约 → 现行口径的单一登记表。每次 ADR 反转政策或机制退役，往本表加一条；旧签名只在本表与迁移指令中出现，不在 living 文档复述。
>
> 消费者：上下文增量同步入口（`/superteam:project-sync`）的退役契约对账（扫消费项目）。

## 用法

- 扫描面：项目内全部 tracked Markdown（含子项目 README，如 `web/README.md` / `autotest/README.md`）、`.claude/rules/`、`scripts/`、git hook 与 `.husky/`。不要只扫根 README。
- 豁免历史与过程载体：`docs/decisions/`（ADR 裁定）、`docs/review/`（带日期的评审快照）、`CHANGELOG.md`、文档文末状态段、`.claude/delivery/`、`.claude/specs/`、`.claude/plans/`、`.claude/todo/`、`.claude/handoff/`。命中只标记，不改写。
- 分组处置：现行文档（必修）/ 规划稿如 `docs/backlog/`（可延后）/ 历史快照（不改）。
- 项目自有退役契约：本表只收跨项目共享政策；项目自己的旧组件库、旧目录、旧服务名、旧 skill 名，从项目 `AGENTS.md`、`docs/decisions/`、`.claude/delivery/*/DECISIONS.md`、`.claude/specs/DECISIONS.md` 提取，扫 living 文档残留引用。ADR 与交付卡本身不改。
- 处置：
  - 现状描述仍写旧口径 → 改为现行口径。
  - 旧脚本 / 旧 hook → 重拷模板或改接薄入口。
  - 退役规则 ID / 死豁免 → 删除，按 `nexusops-plugins list` 对到现行 ID。
  - 判不准是否历史记录 → 标 `unknown` 交用户确认，不硬改。
- 新增条目：政策反转的同一个提交里补本表，并在对账清单留检测点；没进登记表的退役契约视为对账盲区。

## AI 署名禁令

- 旧口径：禁一切 AI 署名 trailer，commit-msg 硬门剥注入并拦残留（`signature-ai-trailer` / `signature-identity` / `signature-generated`）。
- 现行口径：AI 署名与会话 id 自动注入，不剥除（`check-ai-signature.sh`）。
- 检测点：`AGENTS.md` / `.claude/rules/` / `docs/` 的署名条目；`scripts/check-ai-signature.sh` 与 commit-msg hook 是否仍是旧版剥离逻辑。
- 处置：文案改现行口径；旧脚本重拷 [check-ai-signature.sh](../../assets/scripts/check-ai-signature.sh)；hook 改接薄入口；删除 `project.yaml` 里退役规则 ID 的豁免。
- 本仓机检签名：

<!-- repo-retired-signatures:start -->
- `禁 AI 署名`
- `禁止 AI 署名`
- `AI 署名 trailer 禁入`
- `禁 AI 署名 trailer`
- `剥离 Co-Authored-By`
- `自动注入剥离`
- `signature-ai-trailer`
- `signature-identity`
- `signature-generated`
<!-- repo-retired-signatures:end -->

## 机器私有配置旧载体

- 旧口径：`workspace.local` / `workspace.example` / `workspace.local.example` / KEY=value 的旧 `project.local` / `.claude/nexusops-plugins.yaml` / `.claude/ainmm-knowledge.yaml` / `.claude/settings.local.json` 的 env / `DOC_AUTHOR`。
- 现行口径：团队共享 `project.yaml`、机器私有 `project.local.yaml`（gitignore）、模板 `project.example.yaml`。
- 检测点：项目根旧文件、`AGENTS.md` / `docs/` / `.claude/rules/` / `.gitignore` 的引用。
- 处置：按上下文增量同步第 0 步迁移；删旧文件与旧 KEY；文档引用改新载体。

## 版本纪律「人决定」模型

- 旧口径：AI 禁改版本字段，人只拍板何时发，AI 不单独发版。
- 现行口径：AI 跑 `nexusops-plugins version plan` 推导并发起发版，人只确认 major 与 publish/deploy；开发期 Unreleased 累积。
- 检测点：`project.yaml` 的 `nexusops.version` 分节、存量项目 `.claude/rules/versioning.md` 的版本纪律段与 AI 纪律段、`scripts/version-gate.sh` 的 `MODE`。
- 处置：按 `superteam:version-management` 最新骨架改写，保留项目现状值。

## 版本模块 rules 载体

- 旧口径：项目 `.claude/rules/versioning.md` 承载版本开关与填实版（当前版本号、模块布局、发版命令）。
- 现行口径：开关写 `project.yaml` 的 `nexusops.version.enabled`；现状值由 CLI 运行时扫，不产填实文件；门禁走 `scripts/version-gate.sh` 薄入口。
- 检测点：项目 `.claude/rules/versioning.md`、`AGENTS.md` / `docs/` 对它的引用。
- 处置：开关迁 `project.yaml`，旧 rules 文件确认后删除；引用改新载体。

## 项目级观测脚手架

- 旧口径：项目 `.claude/observation/scripts/obs-capture.sh` 自采集，settings hooks 旧扁平格式。
- 现行口径：插件级 hook 采集到全局台账 `~/.nexusops/observation/events.log`（不进 git）。
- 检测点：`.claude/settings.json` hooks 条目、`.claude/observation/` 目录。
- 处置：移除旧 hooks 条目，修嵌套格式；旧目录只提示归档，不自动删。

## 项目指令 CLAUDE.md

- 旧口径：`CLAUDE.md` 作为项目指令载体，或链接指向 `AGENTS.md`。
- 现行口径：`AGENTS.md` 是唯一项目指令真相源；Claude Code 专属指令放 `.claude/rules/`。
- 检测点：项目根 `CLAUDE.md` / `CLAUDE.local.md`；`AGENTS.md` / 子项目 README / docs 里指向 `CLAUDE.md` 的链接或说明（文件已删、引用还在 → 断链）。
- 处置：通用内容并入 `AGENTS.md`，专属内容移 rules，然后删除；不新建任何形态；所有 `CLAUDE.md` 引用改指 AGENTS.md 或对应 rules。

## 退役规则 ID

- 旧口径：短码与旧规则 ID（`signature-*`、`security-*` 简写、`ts` 旧编号）。
- 现行口径：全拼规则 ID；以 `nexusops-plugins list` 当次输出为准。
- 检测点：`project.yaml` 的 `nexusops.exemptions.ignore[].rule`、`.claude/rules/` 与 hook 参数里的规则 ID。
- 处置：`nexusops-plugins explain <ID>` 不存在即退役；删死豁免，改引现行 ID；CLI 过旧先升级。
