# update · 接入与工作空间对账

> `/superteam:project-sync` 的分类对账明细。管 `project.yaml` 配置分节、观测台账与 project-workspace 命令。用户点名观测、workspace 或配置时读；未点名而下令全量同步时同读。
>
> 先跑 `scan.py --section config`（必落键）、`--section hooks`（hook 接线）与 `--section version`（版本开关与遗留载体），机械项以脚本为准；本节判读接入形态、迁移与配置语义项。

## 观测台账

观测采集是插件级的，`plugins/superteam/hooks/` 写全局台账 `~/.nexusops/observation/events.log`。本类查台账健康、旧项目级台账迁移与旧版脚手架残留。

### 台账健康

- 台账存在且有近期数据即健康。`NEXUSOPS_OBSERVABILITY_HOME` 可覆盖位置。
- 不存在或长期无新增时逐项排查：observability 插件是否启用、其 userConfig 面板是否关了 `AINMM_OBS_ENABLED`、`command -v nexusops-observability` 是否可用。被关闭或 CLI 缺失就如实提示。
- 超过约 10MB 应已自动轮转并入当月 `events-<YYYYMM>.log`。归档过大只做归档提示，不删历史。

### 旧台账迁移与残留

- 旧项目级台账：项目 `.claude/logs/observation/` 下存在 `events.log*`、`events-*.log` 或 `detail-*.jsonl` 时，提示用 `nexusops-observability import --from <项目>/.claude/logs/observation` 一次性迁移。迁移整行幂等去重，旧文件保留一版供回滚。
- 旧版脚手架残留会双采重复计数：`.claude/settings.json` 的 hooks 里若有 command 指向 `.claude/observation/scripts/obs-capture.sh`，列出来，确认后移除。
- 项目存在旧版 `.claude/observation/` 目录时，插件已不使用，历史日志含会话痕迹，提示用户自行归档或删除，不自动删。

### settings 格式体检

- 先确认 `.claude/settings.json` 能被 `json.loads` 解析。解析失败通常说明曾被坏 hooks 破坏。
- hooks 条目必须是 `{"matcher", "hooks": [{"type": "command", "command"}]}` 的嵌套结构。
- 发现旧版扁平格式（条目带 `"hook"` 单数键）时标记失效，确认后修成嵌套结构。症状是 Claude Code 报 `Settings file failed to parse` 且 permissions 全部失效。

### 版本与提交门禁脚本

- Gate1 版本门禁只对 `project.yaml` 的 `nexusops.version.enabled: true` 项目对账；未启用跳过，没装不是漂移。`scripts/version-gate.sh` 缺失时提示从 `superteam:version-management` 补拷。`MODE` 固定 `freeze`，Maven 字面布局要 `POM_SYNC=1`；脚本与 harness 模板比对，模板变了提示重拷，确认后覆盖。
- 提交门禁与署名校验默认装，与版本模块无关，始终对账：`scripts/commit-gate.sh` 与 `scripts/check-ai-signature.sh` 逐字与 harness 模板比对，模板变了提示重拷，确认后覆盖。
  - hook 内容对账要覆盖根 `.git/hooks`、`core.hooksPath` 与子包 `.husky/`（如 `web/.husky`）。pre-commit 调 `commit-gate.sh`，版本模块项目再加 `version-gate.sh`；commit-msg 调 `check-ai-signature.sh`；缺任一即列漂移。
  - 路径要能从 hook 执行目录解析。子包 `.husky` 里写 `bash scripts/version-gate.sh` 会解析到子包内不存在的脚本，应改 `../scripts/...` 或根相对路径。
  - hook 里出现内联旧署名逻辑、退役规则 ID 或自写校验时，列清单改接薄入口。
  - 溯源配置对账：`check-ai-signature.sh` 已装但 `project.yaml` 缺 `nexusops.rules.provenance.enabled: true` 时提议开启；post-commit 缺 `check-ai-signature.sh --post-commit` 时提议补。用户明确不要溯源，就写显式 `enabled: false` 并在 README 说明，不留隐式缺省。
  - 分工边界：这些项目脚本管人的提交；模型侧提交纪律（AI 署名、凭据等）由已装插件 hook 零安装兜住，缺项目脚本不等于模型侧裸奔，不重复装配。

## project.yaml 配置分节对账

`/superteam:project-init` 生成 `project.yaml` 并落必落键。早期项目常见整节缺失，hook 静默失效：提交不带会话 id、栈规则零加载都不报错。全量同步必查。

- 必落键：`nexusops.project.name`、`nexusops.rules.provenance.enabled`、`nexusops.rules.push.protected_branches`、`nexusops.knowledge.enabled`。用 `nexusops-plugins config <键>` 逐个探测，缺键提议补，团队共享配置确认后落盘。
- 提交溯源：`scripts/check-ai-signature.sh` 已装但开关未开时提议 `enabled: true`；用户明确不要就写 `enabled: false` 留显式记录，不留隐式缺省。
- 分支保护：`git branch` 有 `master` 或 `main` 主干但键缺失时提议补主干名，纯本地仓写空数组。
- 规则预设：项目有技术栈且启用栈插件但 `nexusops.preset` 未声明时，跑 `nexusops-plugins list -f json`；只出内置 commit、version 规则即栈规则未加载，提议开启并给机器级解包或项目内 vendored 的指引。已声明但加载失败（CLI 退 2）就如实报安装步骤，不静默当未配置、不删配置降级。
- 修正原则：只补缺失键，不覆盖已有值；动团队共享配置前用户确认，沿 rules 确认红线。

## workspace 命令对账

### 存在性与旧载体

- 项目 `.claude/commands/project-workspace.md`：有源码或外部依赖的项目应有；纯文档仓可无，不算漂移。
- 项目根存在 `PREREQUISITES.md` 时，把仍有效的环境、版本、服务与 KEY 信息迁进 `project-workspace` 命令（骨架见 [context-template.md](../init/context-template.md)「project-workspace 命令骨架」节），删旧文件，AGENTS.md 指针改指命令，确认后执行。
- 项目有源码或外部依赖但无该命令时，按同一骨架节生成，按项目实际裁剪，确认后落盘。

### 基线与能力清单对账

- 栈运行时：pom.xml、package.json、pyproject.toml、go.mod 与 lock 文件的版本对命令的「读项目基线」与「能力清单」。新增栈或版本升降就提议改对应行，确认后落盘。
- 依赖服务：compose 或 deploy 文件新增、移除服务时对命令的能力清单，提议增删行；远端服务保持「远端」标注。
- 插件 CLI：项目启用的 CLI 型插件与能力（mysql、docker、playwright-cli、antd、chrome-devtools）对命令的能力清单；安装命令由各插件 skill 与 README 自持，不与项目命令重复；插件升级后安装命令变了，提议刷新对应 skill 与 README。
- 提交守卫 CLI：`nexusops-plugins` 的版本下限与规则 ID 按 update-rules.md 的「退役契约对账」处理；命令能力清单缺该行或下限过旧时按该节提议补或改。
- 规则预设：`project.yaml` 与 `project.local.yaml` 的顶层 `nexusops.preset` 对命令能力清单的预设行；旧的 `nexusops.rules.preset` 写法迁到顶层。声明、安装与加载校验见「project.yaml 配置分节对账」。
- KEY 清单：`project.example.yaml` 的 KEY 对命令「读项目基线」的机器私有值行，补缺失 KEY、删已退役 KEY；只列 KEY 与用途，禁把实际值写进命令。

### 指针与修正原则

- AGENTS.md 的「本地开发」段应有一行「环境预装与一键体检：运行 `/project-workspace`」，缺了机械补。
- 修正原则：只补缺失或改过时步骤，不整文件覆盖；命令不写机器私有值、不臆造版本。
