---
name: version-management
description: "版本管理方法论（选装模块）：提交规范、SemVer、多模块版本同步、发版门禁与发布说明。当用户要「版本 bump、SemVer、多模块版本同步、pom 版本一致性、发版前版本检查、提交规范、commit message 怎么写、生成 changelog、写发布说明、判断要不要发版」时使用。"
disable-model-invocation: true
---

# 版本管理方法论（三层一体）

> Windows 提示：文中 `python3` 命令在 Windows 上按 `python3 → python → py` 择一执行。

版本管理是选装模块，不自动加载、不占项目上下文。开关写在项目 `project.yaml` 的 `nexusops.version.enabled`；启用与否由项目初始化流程按装配信号判定，用户确认后落地。启用后只接门禁与发版流程，不生成 `.claude/rules/versioning.md`，也不产任何填实版文件：当前版本号、模块布局、发版命令由 CLI 运行时扫项目现状。CHANGELOG 生成（发布说明、周报月报、商店文案）任何 git 项目可单独使用，不受开关限制。

## 适用范围判定

以下信号命中任一，推荐启用：发版产物给下游（库或基础组件）、多模块 Maven（模块间版本依赖）、容器或 CI 交付（`deploy/`、Dockerfile、已有 `CHANGELOG.md`、已有 `chore(release): vX.Y.Z` 提交）。纯文档仓库、无下游消费的脚本集合、个人工具推荐不启用。信号缺失或拿不准时问用户，不默认开。

## 三层模型（信号 → 决策 → 记录）

### 提交规范（信号层）

提交用 Conventional Commits，type 是版本位的计算输入，也是发布说明的分组依据。完整格式与映射矩阵读 [references/commit-convention.md](references/commit-convention.md)。

- AI 跑发版脚本写版本字段，禁手写数字，可直接发起发版；人只确认 major 与 publish/deploy 两处。
- 署名与会话 id 由 commit-msg hook 自动注入，不剥除。
- 凡进 git 历史的文本（提交信息与代码注释同罪）禁密码、token、密钥；`nexusops-plugins commit` 的 security-credential-* 规则兜底扫描。

### 版本纪律（决策层）

AI 时代的版本模型是「构建身份 ≠ 发布版本」：开发期版本字段冻结、只登记功能点；版本号唯一写入口是发版脚本，普通提交零写入。

发版期由 AI 发起、项目执行：`nexusops-plugins version plan` 只读算版本、给发版建议与发布说明原料；版本写盘、发版提交与 publish 归项目脚本或 CI。发版提交 `chore(release): vX.Y.Z` 即版本锚点，CLI 是可选加速与校验，不决定发版形态。

major 只给下游可见契约破坏：规则 ID、API、档位与退出码、JSON 与 hook 协议、命令与选项。help 文案、人读输出格式、内部重构不算 major。无发版脚本的项目走同一标准：开发期冻结、发布点统一写版本。按项目形态分档：产品库、持续部署服务、前端 monorepo（release-please）、无发版脚本；Java 多模块用 `${revision}` + flatten。完整细则读 [references/versioning.md](references/versioning.md)。

### 功能点变更记录（记录层）

只记用户或下游可感知的产品特性与行为变化；内部重构、测试、构建、依赖升级不记。开发期按功能点登记，不按提交罗列。发版时用 `version plan` 核对漏记，再按 [references/changelog.md](references/changelog.md) 翻译成发布说明。

## 发版推导与版本冻结门禁

`nexusops-plugins` CLI（≥ 0.12.0）负责算版本、查一致性、写版本、记部署基线，不发版、不提交、不改 CHANGELOG。装不装 CLI 由项目选择，装了只是加速与校验，不改变发版形态。

- 推导：`nexusops-plugins version plan [--base <ref>] [--current <x.y.z>]`。从 Conventional Commits 算 next version、给发版建议（`bump: none` 即不发版），输出发布说明原料，只读。基线缺省取最近 `chore(release)` 发版提交。
- 冻结门禁：`nexusops-plugins version check --mode freeze`。普通提交禁带版本字段变更，发版提交用 `--no-verify` 过。所有用 Unreleased 累积的项目都装这一道，不区分有无流水线。
- Maven 一致性门禁：`nexusops-plugins version check --pom-sync`。拦 parent ref 与版本属性漏跟，仅 Maven 字面版本布局需要，`${revision}` 锁步布局结构性不需要。

### 版本号怎么写

唯一写入口是 `version apply` 或发版脚本，开发期任何提交都不写版本字段（freeze 门禁拦）。发版点的动作顺序：`version plan` 给建议 → `version apply` 按布局写盘 → 发版提交 `chore(release): vX.Y.Z`。持续部署应用用 `version deploy` 打 `deploy/*` 基线，`version plan --since-deploy` 只看上次部署以来的提交。AI 不手写数字，人只确认 major 与 publish/deploy。

写点按形态：前端改 `package.json` 的 `version`；Maven `${revision}` 锁步改父 pom 的 `<revision>`；Maven 字面布局一次改模块 `<version>`、父 pom 属性与下游引用属性；浏览器扩展改 `manifest.json`；持续部署应用可不维护版本号，构建身份用 `X.Y.Z-<sha>`。

### 项目侧 hook 接入

版本门禁薄入口见 [assets/version-gate.sh](assets/version-gate.sh)。复制到项目 `scripts/`，`MODE` 固定 `freeze`，Maven 字面布局置 `POM_SYNC=1`；CLI 缺失时如实提示并放行，不因工具缺失卡住提交。

敏感信息兜底走项目 harness 初始化装的两道门禁：pre-commit 的 `scripts/commit-gate.sh` 调 `nexusops-plugins commit` 扫凭据与提交纪律；commit-msg 的 `scripts/check-ai-signature.sh` 用 `--message-file` 扫消息凭据与署名。占位符放行，检不住不等于允许写。

接入方式：前端项目挂 `.husky/pre-commit`；无 npm 仓库直装 `.git/hooks/pre-commit`，追加一行转发，逻辑本体留在版本化的 `scripts/`；`core.hooksPath` 已设就加到该目录。不覆盖已有 hook，只追加。署名与会话 id 注入与版本无关，属项目 harness，不在本 skill 范围。

## 何时读 reference

- 提交格式与映射矩阵：[references/commit-convention.md](references/commit-convention.md)。
- SemVer、版本模型、多模块布局、前端与 Java 落地全文：[references/versioning.md](references/versioning.md)。
- 功能点变更记录与发布说明生成方法与变体：[references/changelog.md](references/changelog.md)。
- 门禁脚本模板：[assets/version-gate.sh](assets/version-gate.sh)，接入时按项目实际复制到 `scripts/`。
