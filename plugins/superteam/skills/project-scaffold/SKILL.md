---
name: project-scaffold
description: "用户要「新建项目、搭骨架、初始化后端或前端、检查项目配置、补齐配置、配置体检、版本落后要不要升、工具链迁移」或提到脚手架、工程标准对账时加载。团队项目工程标准预设：骨架、版本基线、必配配置。"
user-invocable: false
---

# 项目骨架标准

## 场景路由

新建项目走 `/superteam:project-new`，执行「新建」。存量对账与迁移走 `/superteam:project-migrate`，执行「对账」并按栈读 `references/<stack>.md`。项目上下文初始化先走 `/superteam:project-new`，再交给 `better-project:project-harness`。

每栈一个文件：`references/<stack>.md` 内含基线、必配清单、对账扫描面、冒烟验证、专属红线、版本迁移与陷阱清单。只读当前栈。所有步骤幂等：已绿的项跳过，跑多次结果一致。

## 新建：按预设落骨架

新建不读各栈文件的「版本迁移」节。

### 初始化约束：只搭骨架，禁业务代码

本 skill 只做项目标准与骨架，不做业务实现，也不碰应用架构设计；交付物是能跑起来的地基，业务功能交 `/superteam:director`。

允许落的内容：构建、依赖与配置文件（pom、package.json、pyproject、lock、tsconfig、lint 与注释门配置、Dockerfile、compose）；分层与模块目录（空目录放 `.gitkeep`）；框架装配（启动入口、路由汇总、中间件、统一响应与异常、日志、配置加载、DB 连接与会话、迁移基线）；必配基础组件（自动化测试 AO 基类、fixtures、数据工厂、断言与 allure 工具、settings 配置）；前端选定 UI 库的基础组件与请求封装；健康检查与应用壳。

禁止落业务实体与领域模型、业务表与业务种子、业务 API/Service/Repository 实现、业务页面与组件、业务用例与 BDD feature，以及 `users`/`todo`/`order` 这类示例业务模块；示例只用于理解分层，不落盘。唯一允许的接口是健康检查（Java `actuator/health`、FastAPI `/health`）。冒烟只验编译、启动、健康检查与测试空跑，不验业务功能。初始化结束时业务目录为空是正确状态。

### 步骤 1：确认部件与技术栈

用 AskUserQuestion 问清两项，禁用纯文本提问，禁凭猜测默认。

- 部件：后端、前端、autotest、镜像部署。
- 技术栈：后端 Java 或 Python/FastAPI，前端 React、Vue 或纯前端，以及 DB 与 UI 组件库。

用户未明确就先问再做。完成判据：两项都有用户确认的答案。

### 步骤 2：确认版本基线

读对应栈 `references/<stack>.md` 的版本基线，用 AskUserQuestion 逐项呈现完整版本表。推荐项是「按团队基线」，备选是「指定偏离（说明要改的项）」与「暂缓该部件」。用户提出偏离时，记录偏离项、影响与风险，再按确认结果执行。未确认禁编码、禁落盘；基线项不许默认暗落。完成判据：版本表逐项确认，无默认暗落。

### 步骤 3：落骨架

#### 复制骨架

Java 后端按 `references/java.md` 与 `java:ddd-architecture` 的 minimal-example 创建 DDD 五模块，注释门配置从 `assets/java/` 复制；部署从 `assets/deploy/` 复制脚本与配置，autotest 从 `assets/autotest/` 复制；其余栈按对应 `references/<stack>.md` 与 `assets/<stack>/` 对表复制。所有 `{{...}}` 占位符按项目实际替换，落盘后 Grep `{{` 扫残留。不跑渲染 CLI，不由模板源生成。

版本基线以对应 `references/<stack>.md` 的版本表为准；偏离记入项目 README/AGENTS.md。

#### 非模板栈与前端

Python、React、Vue、vanilla 按对应 `references/<stack>.md` 逐项对表落骨架。前端部件必做设计系统接线，步骤读 [frontend-shared.md](references/frontend-shared.md)「设计系统接线」；只落骨架与必配基础组件，不写业务代码。

根 `.gitignore` 与 `.editorconfig` 从 `assets/common/` 复制；前端 `tsconfig.json`、`vite.config.ts`、`.dockerignore`、`assets/frontend/gen-api-endpoints.mjs`（带 OpenAPI 后端时落项目根 `scripts/`）与后端 `.dockerignore` 从对应 `assets/<stack>/` 复制。

#### git 门禁装配

全栈必做，幂等：

```bash
bash "${CLAUDE_PLUGIN_ROOT}/scripts/git-gate.sh" <项目根>
```

脚本装 pre-push 同步检查，push 前远端有新提交即拦并提示 `git pull --rebase`；同时设项目级 `pull.rebase`、`rebase.autoStash`、`fetch.prune`。逐行核输出：项目已有自定义 pre-push 或同名配置时，装配器跳过并提示，不覆盖、不重装。

完成判据：文件树匹配对应 `references/<stack>.md` 必配清单且无业务代码；git 门禁装配完成且无失败提示。

### 步骤 4：冒烟验证

按对应 `references/<stack>.md` 的「冒烟验证」节逐部件跑。复制过骨架的项目先 Grep `{{` 扫残留再冒烟。完成判据：各部件冒烟全过，无残留占位符。

### 步骤 5：质量度量 CLI 检查

按「公共检查」的质量度量 CLI 执行，必做。完成判据：doctor 无 `FAIL` 状态。

### 步骤 6：全局架构篇（条件步，料齐即产）

先扫项目已有的业务文档：PRD、backlog、原型、需求文档。

有业务文档时，加载 `architecture:architecture`（正文即架构契约与证据模型），建模走其 system-modeling 视图；初始化阶段无业务代码，按目标态蓝图建模，节点标 `state=proposed/target`。模块划分与架构建模按项目现状判断，不套模板。产出 L1 系统上下文与 L2 容器/模块视图，图源由 `diagramming:diagramming` 选型落盘。按 `superteam:project-knowledge` 的结构 reference 落 `architecture/` 目录，目录未建则首篇落盘即建。内容最低集按 `architecture:architecture`：技术标准引用本 skill 的 references 不重写，业务全景用来支撑领域划分、边界与横切决策。

architecture 或 diagramming 未装、加载失败时，不硬写纯文字清单，在交接语里标注「架构方法论未接入，全局架构篇待 architect 补产（需启用 architecture + diagramming 插件）」。没有业务文档时跳过不硬产，交接语标注「全局架构篇待首个需规时由 architect 补产」。完成判据：有业务文档则架构篇落盘，无则交接语标注待补。

### 步骤 7：交接

编码时加载对应栈 skill。上下文初始化交 `better-project:project-harness`；从 `/superteam:project-new` 进入时入口已执行，不重复。后续交付走 `/superteam:director`。完成判据：交接报告含栈 skill、上下文入口与后续交付入口。

## 对账：按预设补齐存量

### 步骤 1：确认对账范围

先问清这次对哪些部件（后端、前端、autotest、镜像部署或全部），再确认栈。

后端栈用 Grep 依证据判断：`pom.xml` 为 Java，`pyproject.toml` 为 Python/FastAPI，`go.mod` 为 Go。前端栈用 Grep `package.json` 判断 React 或 Vue。拿不准就问用户，不瞎猜。完成判据：对账部件与栈都有确认结果。

### 步骤 2：扫现状

按栈读对应 `references/<stack>.md` 的「对账扫描面」节，逐部件确认配置与栈证据。完成判据：各部件配置已读，栈证据齐。

### 步骤 3：逐项对表

注释门与 lint 圈的判据见对应栈 `references/<stack>.md` 的「对账扫描面」与 Checklist；解析失败、非法条目或圈定路径不存在都记 missing。

对表以 `references/<stack>.md` 为基准，读版本表、必配清单与 Checklist 逐项 diff。版本、命令、红线照抄，不自行替换。版本漂移读同文件「版本迁移」节；未涉漂移不加载。

处置分四类：

- 缺：标准「必配」项在项目里找不到（含依赖、配置文件、骨架目录）。列出来，用户确认后按 `references/<stack>.md` 补齐。
- 漂：同一项存在但与基线不同。版本漂移按基线迁移，这是默认动作：列目标版本、breaking 风险与迁移步骤，用户确认范围后执行；不默认保留旧版本，确需保留必须写明理由与复评时间并记入项目 README/AGENTS.md。形态或换栈偏移（pip 换 uv、antd 换 element-plus、换 DB）只识别不实施，指路 architect 或 `/superteam:director`。
- 按需：标准标注「按需」的项没配（如 openpyxl 或 POI），跳过不报或一行带过。

各栈专属红线见对应 `references/<stack>.md` 的「专属红线」节。完成判据：四类处置逐项有结论。

### 步骤 4：确认后补齐

缺项按 `references/<stack>.md` 落依赖、配置与骨架目录，逐项标注「补了什么、怎么验证」。动存量文件前先读原文件，合并式补齐，不整体替换。

存量项目一律逐项对账，不做模板 diff/update；模板文件以 `assets/` 为基线，项目已改过的以项目为准。

git 门禁对表与补装：在项目根跑 `bash "${CLAUDE_PLUGIN_ROOT}/scripts/git-gate.sh" <项目根>`。输出「已就位 / 已配置」即绿；「未覆盖」说明项目有自定义 pre-push，列入报告交用户决策。完成判据：补齐项均带验证方式，存量文件未被整体覆盖。

### 步骤 5：冒烟复验

按对应栈 `references/<stack>.md` 的「冒烟验证」节逐部件复验补齐项，不只改文件。完成判据：各部件冒烟项全过，证据写进报告。

### 步骤 6：质量度量 CLI 检查

按「公共检查」的质量度量 CLI 执行；已装齐则跳过（幂等）。完成判据：doctor 无 `FAIL` 状态。

### 步骤 7：lint 圈范围对账（条件步，机器级）

项目接规则 lint（hook、launcher 或手动全量）时，在项目根 `project.yaml` 的 `nexusops.rules.lint.scan_paths` 配圈范围，按栈圈定生效目录。pytest 栈必圈：接口测试是专项，不圈则全仓 `.py` 都进检查面；其余栈按工程布局按需圈。条目相对 `project.yaml` 所在目录（即项目根）解析，前缀包含判定，findUp 取最近配置。语义按 `nexusops-plugins lint` 的项目级圈范围说明执行。补齐后按各栈 `references/<stack>.md` 的 Checklist 人工复核，missing 清零；项目不接 lint 或无对应栈源码可跳过（幂等）。完成判据：missing 清零或明确跳过理由。

### 步骤 8：报告

对账报告必含四样：对账结果的四类计数（绿、缺、漂、按需）；补齐清单（文件:行 + 内容）与冒烟证据；保留偏离清单（理由 + owner + 复评期限，无期限不得保留）；每项补齐的一行回退方式。完成判据：四类计数、证据、回退行齐备。

## 公共检查（新建与对账共用）

### 冒烟验证

落盘或补齐后必须复验，不只改文件。按部件读对应 `references/<stack>.md` 的「冒烟验证」节执行。复制过骨架的项目先 Grep `{{` 扫残留，再按部件跑冒烟。

### 质量度量 CLI

必做，机器级一次装好、多项目复用。跑 `nexusops-insight metrics doctor`，检查默认目录 `~/.nexusops/tools`（`NEXUSOPS_HOME` 改根、`QUALITY_TOOLS_DIR` 改工具目录），确认 `crapper/`、`dryer/`、`mutator/` 三库齐备且 mutator 与 crapper 同级，确认项目 `.gitignore` 含 `.metrics/`。出现 `FAIL` 状态时跑 `nexusops-insight metrics install` 补齐，insight 不可用才手工 clone。网络不通即报阻塞，不继续：三库是质量硬门必需依赖，不降级、不跳过。布局与调用细节以 `code-quality:quality-metrics` 为准；已装齐则跳过（幂等）。

## 标准速查

| 部件 / 栈 | reference | 关键点 |
| --- | --- | --- |
| 后端 Java | [Java](references/java.md) | DDD 五模块 + Checkstyle 注释门 |
| 后端 Python | [Python](references/python.md) | uv + FastAPI + ruff/mypy strict |
| 后端 Go | [Go](references/go.md) | net/http + sqlc/pgx + slog |
| 前端 React | [React](references/react.md) | 默认 shadcn/ui，禁手搓 |
| 前端 Vue | [Vue](references/vue.md) | 默认 element-plus，禁手搓 |
| 前端纯静态 | [vanilla](references/vanilla.md) | 不用 React/Vue |
| 前端共享 | [frontend-shared](references/frontend-shared.md) | 契约生成、格式基线、设计系统、前端红线 |
| autotest | [autotest](references/autotest.md) | AO 骨架 + BDD + pre-commit |
| 部署与镜像 | [deploy](references/deploy.md) | 镜像基线 + 部署脚本写法 |

每栈文件的「版本迁移」「陷阱清单」按需读；前端三栈的版本迁移读 [frontend-shared.md](references/frontend-shared.md)「版本迁移」。可直接复制的配置在 `assets/<stack>/`（pyproject、pre-commit、eslint、prettier、tsconfig、vite、Makefile、Dockerfile、dockerignore、pytest.ini 等）与 `assets/frontend/`（prettier 配置、`gen-api-endpoints.mjs`），根 `.gitignore` / `.editorconfig` 在 `assets/common/`，md 只留判据与指针。部署脚本写法读 [deploy.md](references/deploy.md)「部署脚本规范」与「部署脚本模板索引」。

## 版本基线迁移（按栈）

版本漂移按目标迁移，每项迁移单独提交，不与业务改动混在一起。按漂移栈读 `references/<stack>.md`；前端三栈读 [frontend-shared.md](references/frontend-shared.md)「版本迁移」。

## 红线

- 初始化阶段禁实现业务代码：只落骨架、必配基础组件与健康检查，判据见「新建」的初始化约束。
- 未经用户确认禁动工：后端栈、前端框架、UI 组件库、DB 选型必须先问。
- 禁跳过版本基线逐项确认：全表确认后才可编码或落盘，禁默认暗落。
- 搭骨架时禁把必配项降为「按需补」：各栈 `references/<stack>.md` 的「必配」清单是硬要求。
- 禁现场漂移版本基线：项目确需偏离先向用户确认并记入项目 README/AGENTS.md；基线本身要改就改本插件并发版。
- 各栈专属红线读对应 `references/<stack>.md` 的「专属红线」节：Java Checkstyle、Python 工具链、前端设计系统与注释门、autotest lint 圈、镜像构建。
- 禁把各栈编码方法论复制进本 skill：真相源在各栈 skill，本 skill 单向引用。
- 未经用户确认禁动存量：版本漂移默认按基线迁移，确认范围后执行。确需保留必须写理由、owner 与复评期限，无期限不得保留，并记入项目 README/AGENTS.md。
- 禁迁移与业务改动混提交：每项版本迁移单独提交，迁移失败可整体回退。
- 禁只改一处版本：同一版本散布多处时逐处同步，漏一处即混搭。多处指 pom、pyproject、package.json、pre-commit、Dockerfile、compose、.env 与部署脚本。
- 换栈迁移只识别不实施：组件库、DB、包管理形态的大迁移指路 architect 或 `/superteam:director`，不越界改存量代码。唯一例外是 Python 工具链迁移：先向用户确认范围，迁移本身是强制项。
- 禁盲覆盖项目已有配置：合并式补齐，不动项目自有内容。
- 禁补齐后不冒烟就报完成：每个部件按对应栈 `references/<stack>.md` 的「冒烟验证」复验。

## 验收

逐栈验收项按各 `references/<stack>.md` 的 Checklist 执行，链接见「标准速查」。

两条机器可判定验收命令全部退出 0 才算过：

```bash
nexusops-insight metrics doctor
nexusops-plugins lint --changed
```
