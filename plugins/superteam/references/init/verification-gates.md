# 验证门禁底稿

> 项目门禁的唯一底稿：有哪些门、按什么顺序执行、每道门判什么。`/superteam:project-new` 与 `/superteam:project-sync` 按检测到的栈把本稿填实为项目 `.claude/rules/verification-gates.md`（会话自动加载）。项目真实命令、模块名、覆盖率基线由 init 扫描填实，工具链模板按栈配 `superteam:project-scaffold` 的 references。插件 skill 不复制本稿，编码时以项目版为准；项目未 init 时按「各栈命令形态速查」的通用形态执行，不凭记忆臆造。
>
> 生成项目版时，填实后删掉模板素材：各栈命令形态速查、未启用版本模块的条目、工具分工表、通用示例清单。成品只留本项目判定与真实入口，不留 init 期状态横幅。

## 术语与门序

门序就是执行顺序：Gate1 提交前（pre-commit 自动）→ Gate2 编译与类型 → Gate3 架构与约束 → Gate4 单元测试 → Gate5 集成与 E2E。Gate6（AC 样例变异）是条件门；性能验证是专项活动，按发布、里程碑或热路径变更的节奏执行，唯一真相源是 `performance:performance-testing`。

语义名是契约，编号只是顺序索引：插件方法论用语义名，不写编号；编号只在本底稿、项目 rules 与 `superteam` 编排侧出现。

归属分层：判定口径只在本底稿；某类测试的执行方法论在域插件（接口与 UI 走 `autotest`，性能走 `performance`，样例变异走 `autotest:test-design`）；项目真实命令在项目 rules；门序与放行策略在 `superteam` 编排侧。单独使用域插件不需要上游门禁上下文，域插件按自己的判定口径执行；只有编排侧按交付链决定跑哪些门、何时放行。

门禁报错应能回答「违反了什么规则、错在哪、怎么修」。

## 可执行入口（项目侧硬约定）

项目 rules 里的门禁命令只写脚本入口：`bash scripts/check.sh`、`bash scripts/build.sh`、`bash scripts/test.sh <受影响参数>`、`bash scripts/dev.sh`。真实命令、顺序、重试与健康等待都在脚本里；没有对应脚本的常用操作先补薄脚本再写门禁。禁止在 rules 里堆裸命令序列，或用「记得先 clean」这类口头约定代替。

脚本必须兼容 Linux、macOS 与 Windows（Git Bash）：不用 GNU-only 参数与 bash 4+ 特性，解释器走 `python3 → python → py` 解析链。

Java 构建脚本必须内置坏桩防护：build 前 clean（失败重试加强删 target 兜底）；暂停 IDE Java 语言服务（`redhat.java` 与 jdt.ls）；产物扫 class 常量池的 `Unresolved compilation` 标记，`jar tf` 扫不出这个标记，不算数。有坏桩即重试，仍失败则非零退出。

## Gate 1 · 提交前门禁（pre-commit hook）

提交前自动校验，拦截不合规提交，由 git pre-commit hook 触发，无需手动跑。

- 核心校验①（版本模块，选装）：普通提交禁带版本字段变更，版本字段只由发版脚本改，方法见 `superteam:version-management` 的 `references/versioning.md`，发版提交用 `--no-verify` 过。门禁实现在 `nexusops-plugins version check --mode freeze`，判定细节查 `nexusops-plugins explain version-freeze`，薄入口是 `superteam:version-management` 的 `assets/version-gate.sh`（`MODE=freeze`）。
- 核心校验②（版本模块，选装，Java 与 Maven）：pom 版本一致性，拦「bump 后没跟全」，判定细节查 `nexusops-plugins explain version-pom-sync`，门禁实现在 `nexusops-plugins version check --pom-sync`，薄入口同上（`POM_SYNC=1`）。
- 核心校验③（默认装）：commit 署名与会话 id 自动注入，不剥除。门禁是 `scripts/check-ai-signature.sh`，挂 commit-msg hook，因为只有它拿得到 message 文件路径。脚本模板在 [check-ai-signature.sh](../../assets/scripts/check-ai-signature.sh)。

脚本模板由项目复制到 `scripts/` 并接入：前端 husky 项目挂 `.husky/`；无 npm 仓库直装 `.git/hooks/`，追加一行转发，逻辑本体留在版本化的 `scripts/`，重克隆后重接一次；`check-ai-signature.sh` 挂 commit-msg。

①② 是否装由命令按版本化交付信号判定，开关读 `project.yaml` 的 `nexusops.version.enabled`，方法见 `superteam:version-management`。③ 默认装，署名校验与版本无关；溯源台账需另接 post-commit，脚本用 `--post-commit` 形态，接入说明见脚本头。

| 校验项 | 触发条件 | 通过标准 |
| --- | --- | --- |
| lint 与 format（前端 / Python） | staged 含 `src/*.ts/tsx`（排除 test）或 `*.py` | eslint、prettier 零错（lint-staged），或 ruff format --check 与 ruff check 零错 |
| 版本字段冻结（版本模块，选装） | staged 含版本文件的修改或重命名（pom.xml、package.json、manifest.json；新建、删除、移动清单文件不算） | 普通提交不带版本字段变更（自身 `version` 或 `<revision>`）；发版提交 chore(release) 走 `--no-verify` |
| pom 版本一致性（版本模块，选装，Java） | staged 含任意 `pom.xml` | 子模块 `<parent><version>` 等于父 pom 自身版本；`<properties><xxx.version>` 等于对应模块自身版本 |

## Gate 2 · 编译与类型

最低门槛是代码能编译通过、类型正确。

内环只做增量编译与类型检查：不 `clean`，不 `package`、`verify`、`build`，这些归交付基线。`clean` 只在依赖变更、语言版本切换或增量产物疑似脏（ecj 病桩）时用，属全量重编。项目接入注释门机检时，`validate` 或 lint 违规即 Gate2 红。命令形态见「各栈命令形态速查」，项目真实命令优先，项目 rules 自动加载。

## Gate 3 · 架构与约束

查分层与组织合规、无循环依赖、不违反 known-bad-patterns 红线。手段是静态分析、栈规范自检与红线逐条对照。有分层边界机器门的项目（前端 eslint boundaries、Python import-linter）随 lint 一并跑，零命中才算过。

## Gate 4 · 单元测试（受影响优先）

相关单测全绿。作用域默认只跑受影响集：改动文件对应的测试，加上被改符号的调用方测试，不是全量套件。受影响集命令按栈见「各栈命令形态速查」，项目填实版在项目 rules。

全量只在以下条件跑，并在证据里写明触发条件：交付基线、发版、CI；跨模块公共契约变更；影响面无法判定；用户明确要求。项目只给了全量命令时，命令形态照项目，作用域自行限定，按栈选受影响集参数，不因项目命令是全量就每次跑全量。

- 覆盖率 ratchet 不下降：新增或修改的代码补测到项目既有基线水平。配置与基线归栈工程标准（`superteam:project-scaffold` 的 references），项目 rules 填实基线。
- 返工只重跑失败与受影响用例，不整轮全量重跑。
- `--changed` 类参数只跑改动过的测试文件，不覆盖被改动代码影响的测试，不能替代受影响集（如 `vitest related`）。

## Gate 5 · 集成与端到端

需要后端服务在跑，按项目实际用 compose 或启动脚本起全栈。项目有网关时，网关是唯一入口：测试、调试、前端一律走网关端口，禁止直连后端服务端口，绕过网关等于越权，可伪造可信头。命令形态见 `autotest:pytest-autotest`。作用域同样受影响优先：接口按受影响用例或 marker，UI 按受影响 spec。全量回归只在交付基线、公共契约或影响面不可判时跑，证据写触发条件。

## 前端可视化验证（交互确认）

涉及交互或样式的前端改动补本节，需要前端 `dev` 起、后端在跑。起服务的编排（单服务器或多服务器的启停加端口就绪等待）用 `autotest:pytest-autotest` 的 `scripts/with_server.py`，先 `--help` 当黑盒用；验证时先等 `networkidle` 再查 DOM。优先用浏览器工具走真实交互（项目内 `/playwright-cli`、Playwright MCP 或 chrome-devtools MCP，按项目实际可用工具），确认四件事：主题切换无样式塌陷，多主题或暗色项目重点看组件库变量链是否跟随（如 EP 的 `--el-*`）；表格宽屏填满不滚、窄屏横滚且首末列固定；状态展示是「点、字、色」三件套，不只靠颜色；路由切换后无残留定时器副作用，控制台无卸载后告警，首进无 reset.css 层叠 bug（文字变黑先查未分层 reset.css）。

页面查看工具按场景选，不混用：

| 工具 | 是什么 | 何时用 |
| --- | --- | --- |
| CLI 驱动浏览器（如 `/playwright-cli`） | 项目内 skill，终端 CLI 连续操作（open、snapshot、click、type、eval、console、requests） | 日常页面查看、交互探查、抓 state、cookie、控制台与网络，默认首选 |
| Playwright MCP（`.mcp.json` 的 `playwright`） | MCP 工具调用式单次交互（`browser_*`） | 工具调用形式（workflow 或 subagent 里）、单次截图或快照 |
| 独立 Playwright 测试仓（持久化 UI 回归） | 独立 repo 存长期跑的 UI 回归用例（四层映射加 storageState） | 要沉淀成回归用例、跨重跑的 |

三者不互斥。别用测试仓做一次性查看，也别开 CLI 去跑要持久化的回归。项目实际工具集以项目 rules 为准。

## 性能验证（专项）

性能验证按发布、里程碑或热路径变更的节奏执行。方法论、场景分层、判定口径与报告模板以 `performance:performance-testing` 为唯一真相源；输入依据是 spec 的性能目标与热点路径节（目标、环境、数据量与并发、场景三要素）。交付侧留下依据与「待专项验证」项。

## Gate 6 · AC 样例变异（条件门）

满足任一触发条件就要做，不是每次改代码都跑：story 有精确取值约束（长度、格式、阈值、默认值等）或状态机；涉及金额、计费、权限或审批流转；样例能表达为「输入加期望」的机器可核对对；story 契约有结果锚点。纯 UI 布局视觉走查、文档配置基建、无业务规则的 CRUD 透传不触发。

最低门槛：测试按 `AC_EXAMPLES_FILE` 表驱动，样例与 runner 作为版本化测试资产（`tests/mutation/examples/<specId>.json` 加 `tests/mutation/runner/test_ac_mutation.py`），不散落魔法值；变异作业独立于默认测试套件，可进 CI（PR 受影响加夜间全量，manifest 走 cache）。变异只改样例单元格（布尔、整数、浮点、日期、时长、列表、字符串抖动），一次一格；有结果锚点时另做结果变异（码置坏、文件截断、读回旧值、回执拒绝）；runner 退出码 0 为通过、1 为失败、其他为基础设施错误。

判定：全部执行变异 killed 且无 error 才算 PASS。`survived` 说明断言弱、测试没消费样例或没读原产物，返工补断言；`error` 修 runner 或环境，修不了记 `SKIP(未验: 原因)`，不算 PASS。

变异覆盖率（有变异的锚点除以应变异锚点）与变异检出率（被杀死除以已执行）分开报，两个数不合并。差分复用按 examples 内容哈希加测试实现哈希；默认 hard 级，单 story 不超过 50 个变异，只跑受影响用例。

执行器是 `autotest:test-design` 的 AC 样例变异门，命令 `nexusops-autotest ac-mutation`，runner 读 `AC_EXAMPLES_FILE` 与 `AC_MUTATION_CASE_ID`；触发、schema 与 runner 契约见其 `references/ac-example-mutation.md`。CI 里配成 required job，路径过滤含 `tests/mutation/**` 与触发 story 的变更。

分层：本门管需求级断言；核心逻辑源码变异走 `code-quality:mutation-testing` 的框架路由（Java PIT、前端 Stryker、Python mutmut 或 cosmic-ray，`mutator` 做跨栈统一快照），两层互补。Gate6 不替代 Gate5，也不替代源码质量度量（CRAP、变异、DRY 归 `code-quality:quality-metrics`）。

## 各栈命令形态速查（init 填实用）

Gate2 与 Gate4 按检测到的栈取对应行，再扫项目构建与测试配置提取真实命令填进项目 rules，扫不到的留 `<按项目实际填>`。monorepo 命令按模块限定：Maven 用 `mvn -pl <模块> -am`，pnpm 用 `pnpm --filter <包>`，Python 子包用 `cd <子目录> && uv run ...`。Gate 表可按模块行填，扫 `deploy/` 脚本提取端口与网关入口填进 Gate5。

### Gate2 编译与类型

| 栈 | 命令形态 | 通过标准 |
| --- | --- | --- |
| Maven | `mvn -pl <改动模块> -am compile` | BUILD SUCCESS |
| 前端（React、Vue、静态） | `pnpm type-check` 加 `pnpm lint`（Vue 内部必须 vue-tsc，tsc 不解析 .vue） | 类型检查与 eslint 零错 |
| Go | `gofmt -l .`（无输出）加 `go vet ./...` 加 `go build ./...`（有 `-tags` 时带上） | 零输出、零 error |
| Python | `uv run ruff format --check . && uv run ruff check . && uv run mypy src tests` | 零 diff、零 error |

### Gate4 受影响集

| 栈 | 受影响集命令 |
| --- | --- |
| Maven | `mvn -pl <改动模块> -am -Dtest=<受影响测试类> -Dsurefire.failIfNoSpecifiedTests=false test` |
| pytest | `uv run pytest <受影响测试路径> -q`（返工收敛用 `--lf`） |
| Go | `go test -race ./<改动包>/...`（返工加 `-count=1` 关测试缓存） |
| pnpm（vitest） | `vitest related --run <改动文件>` 或指定测试文件 |

### 条件门（按栈启用）

| 门 | 栈 | 命令 | 通过标准 |
| --- | --- | --- | --- |
| 依赖门禁 | Go | `go mod tidy && git diff --exit-code go.mod go.sum` 加 `govulncheck ./...` | 零漂移、零漏洞 |
| 依赖门禁 | Python | `uv lock --check` 加 `uv run pip-audit` 加 `uv run deptry .` | 全绿 |
| 分层契约 | Python | `uv run lint-imports` | 契约零违反 |
| 生成物漂移 | Go | `go generate ./...` 后 `git diff --exit-code` | 生成物零漂移 |
| 迁移 | Python | `uv run alembic check` 或 `alembic upgrade head` | 模型与迁移零漂移 |
| 迁移 | 各栈 | 项目迁移命令（Java 与 Flyway、Go 迁移入口按项目） | 全绿 |

## 默认改动后的最小验证集

- 纯后端：Gate1（pre-commit 自动）→ Gate2 → Gate3（`detect_changes` 加分层自检）→ 触及逻辑则 Gate4（受影响集，不全量）。
- 纯前端：Gate1 → Gate2 → Gate3（架构与约束自检）→ 涉及逻辑则 Gate4 → 涉及交互则可视化验证。
- 跨端或接口变更：补 Gate5（受影响用例、marker 或 spec）。
- 全量构建与全量测试属交付基线、发版与 CI，不在每批内环与每次返工跑。
- 性能验证按发布或里程碑节奏由性能专项执行，交付说明列出「待专项验证」项与依据。
- 命中 AC 样例变异触发条件：补 Gate6，表驱动加 runner，全 killed 且无 error 才算过；survived 不允许合并。
- 改项目 base（若有）：先 `install` base，再验依赖它的服务；普通服务间依赖按模块增量编译覆盖，不重装。
