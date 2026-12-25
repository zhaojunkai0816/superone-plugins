# 版本管理规范（提交规范 → SemVer → 功能点记录与发布说明）

适用范围（选装模块）：本规范解决「版本化交付」场景（发版产物给下游、多模块版本依赖、产物缓存、发布说明产出）。库、服务、基础组件适用；纯文档、无发版产物、无下游消费版本的项目不启用（项目初始化流程形态判定），未启用项目无版本 bump 与 CHANGELOG 约束、不装版本冻结门禁。CHANGELOG 生成（发布说明、周报、月报）任何 git 项目可单独用，见 [changelog.md](changelog.md)。

三层一体：提交规范（信号）→ 版本纪律（决策）→ 功能点变更记录与发布说明（记录）。提交格式全文在 [commit-convention.md](commit-convention.md)，记录与发布说明方法在 [changelog.md](changelog.md)，本文件管 SemVer 语义与版本纪律。

载体：开关写项目 `project.yaml` 的 `nexusops.version.enabled`，不生成 `.claude/rules/versioning.md`；当前版本号、模块结构、发版方式与发版脚本路径由 CLI 运行时扫项目现状，不产填实版文件。

发版推导用 `nexusops-plugins version plan`（从 Conventional Commits 算 next version、给发版建议、输出发布说明分组原料；需 ≥ 0.12.0）。版本字段写入优先用 `version apply`（按布局写 JSON、Maven revision 或字面版本）或项目发版脚本，持续部署应用用 `version deploy` 记录基线。AI 不手写数字。

提交前版本冻结门禁用 `nexusops-plugins version check`（`--mode freeze` 全项目统一，`--pom-sync` 用于 Maven 字面布局；判定与豁免细节 `nexusops-plugins explain version-freeze` 与 `version-pom-sync`），项目 hook 薄入口 [version-gate.sh](../assets/version-gate.sh)（MODE 固定 freeze，POM_SYNC 按布局，CLI 缺失放行）。

敏感信息禁令：项目 `scripts/commit-gate.sh` 在 pre-commit 扫 staged diff，注释行一并命中（见 commit-convention.md「敏感信息禁令」）；署名与会话 id 注入归 commit-msg 与 `scripts/check-ai-signature.sh`，不由本 skill 覆盖。

## SemVer 通用规则

[SemVer](https://semver.org/lang/zh-CN/)：`主版本号.次版本号.修订号 (Major.Minor.Patch)`，如 `1.2.3`。

- 主版本号 (Major)：不兼容的 API 修改时递增，次版本号与修订号重置为 0。
- 次版本号 (Minor)：向下兼容的功能性新增时递增，修订号重置为 0。
- 修订号 (Patch)：向下兼容的问题修正时递增。

关键规则：

- 格式 `X.Y.Z`，X、Y、Z 均为非负整数，禁数字前补零（`1.01.0` 错误）。
- 初始开发 `0.y.z`，API 可能随时变动；`1.0.0` 标志公共 API 稳定。
- 先行版本用 `-`（`1.0.0-alpha`、`1.0.0-beta.1`），优先级低于对应稳定版本。
- 构建信息用 `+`（`1.0.0+20260630`），比较时忽略。
- 不可变性：已发布版本内容禁止修改，任何修改须发布新版本。

版本比较从左到右比 Major、Minor、Patch，第一个不同数字决定优先级；相同则先行版本低于稳定版本：

```text
1.0.0-alpha < 1.0.0-alpha.1 < 1.0.0-beta < 1.0.0 < 1.0.1 < 1.1.0 < 2.0.0
```

## AI 时代版本模型：构建身份 ≠ 发布版本

AI 高频改码下，版本管理的第一性原理是把「每次构建的唯一标识」与「对外发布的正式版本」分开。

1. 构建身份 ≠ 发布版本：每次提交有唯一可追溯的构建身份（CI 生成、带 sha 或构建号），正式版本是低频的 SemVer。
2. 版本号是算出来的，不是写出来的：下一个版本由 `nexusops-plugins version plan` 从 Conventional Commits 推导（type 到版本位的映射见 [commit-convention.md](commit-convention.md) 矩阵），AI 跑脚本拿结果、禁手写数字，写盘由发版脚本按布局执行。
3. AI 直接决定并发起发版：算版本、整理功能点记录、由发版脚本写版本字段、发版提交都由 AI 执行；人只保留两处介入点，major 的破坏性判断（对外契约承诺）与 publish 或 deploy 执行（不可逆对外动作）。发版记录以 `chore(release): vX.Y.Z` 提交加 CHANGELOG 为版本锚点。

## 契约边界（什么才算 major）

major 只给下游能观察到的契约破坏，不是「代码改动大」：

| 契约面 | 示例 |
| --- | --- |
| 规则 ID、公开 API、导出符号 | 删除、重命名 |
| 档位与退出码 | 严重级别取值、命中即非零退出 |
| JSON、输出 schema | 字段名、取值、结构 |
| hook、插件协议 | 命令、入参、stdout 形状 |
| CLI 命令、选项 | 删除、重命名、新拒绝过去接受的输入 |

不算 major（即使改动很大）：help 文案与分片、人读 text 行格式、着色、did-you-mean、内部重构、测试、脚本、文档、纯误报收口（patch）。判据一句话：下游不跟这个版本会不会出错或解析失败，不会就不是 major。把 UX 与内部整理升成 major 会让下游无法判断哪个版本真要跟，造成版本通胀。

## 工具分工：算与查归 CLI，发版归项目

| 层 | 谁做 | 边界 |
| --- | --- | --- |
| 推导 | `version plan` | 只读，算 next version 与发布说明原料 |
| 校验 | `version check` | 确定性一致性检查，冻结或 Maven 同步 |
| 执行 | 项目脚本或 CI | 写版本、发版提交、publish |

推导层只读，不写文件、不发版；校验层的冻结与 Maven 同步由项目决定装不装；执行层调 `version apply` 或项目发版脚本写版本、发版提交、publish，插件不提供统一发版脚本。CLI 是可选加速与校验，不是发版控制器：不装 CLI 时按本文流程用标准命令或项目脚本执行同样成立，装了也只做推导与检查，发布动作永远在项目自己的执行层。

## 版本纪律：角色与开发期

### 角色分工

- AI：写代码并按提交规范产出提交（type 准确、BREAKING 显式），发起并执行发版（跑 `nexusops-plugins version plan` → 整理功能点记录 → 由 `version apply` 或发版脚本写版本字段 → 发版提交）。AI 不手写版本数字，也不直接编辑版本字段，写盘交 `version apply` 或发版脚本。
- 项目发版脚本或 CI：算版本与发版建议 → 整理功能点记录 → 写版本字段 → 发版提交 → 发产物。本地与 CI 跑同一份，本地默认 dry-run 预览，CI 带凭据真发。发版提交即版本锚点。
- 人：只在两处介入，确认 major 是否真破坏对外契约，确认 publish 或 deploy 执行（发布不可逆、已发布版本不可变），其余不参与。

### 开发期（版本字段冻结）

- AI 不手写版本字段（package.json `version`、pom `<revision>`、manifest.json `version`），版本字段只在发版提交里按推导结果写入，普通提交不带版本变更，冻结门禁 `version check --mode freeze` 拦截（豁免边界 `nexusops-plugins explain version-freeze`）。
- 变更登记按功能点：完成一个用户或下游可感知的增量时在 `## [Unreleased]` 记一条（不写版本号）；内部重构、测试、构建、依赖升级、注释清理不记。发版时一次性归位到 `## [X.Y.Z] - <日期>`，版本号只在发布点出现，不会变成「提交计数器」。
- 产物可追溯由构建身份承担：镜像 tag `X.Y.Z-<sha>`、CI 构建号或唯一 SNAPSHOT，下游区分产物靠 sha 化标识，不靠人改版本号。这同时消灭「忘升」（下游拿旧产物缓存）与「乱升」（AI 顺手填数字）两类事故。

## 发版期（AI 发起，项目执行）

以下是一条参考流水线，按项目形态裁剪（见「适用形态分档」），不是插件强制的唯一路径，项目有自己发版脚本或 CI 时以项目流程为准。

```text
scripts/release（项目自有；本地 / CI 同一份，本地默认 --dry-run）
  1. precheck    工作区干净、在主分支、与远端同步
  2. compute     nexusops-plugins version plan [--base <ref>]    # 从提交推导 next version + 分组提交
  3. changelog   AI 按 changelog.md 把分组提交翻译成用户语言；把 ## [Unreleased] 归位为 ## [X.Y.Z] - <日期>
  4. bump        发版脚本按项目布局写版本字段（Java: versions:set-property 改 <revision>；前端: package.json）
  5. release     发版提交 chore(release): vX.Y.Z（--no-verify 过 freeze 门禁）
  6. publish     本地默认 --dry-run 只打印计划；CI 带凭据才真 deploy 或 publish（执行前人确认）
```

护栏四条：

- 版本字段写权归发版脚本：AI 跑脚本写入，禁手工填数字，人可复核。
- BREAKING 必须显式标记（`!` 或 footer），major 执行前人确认「是否真破坏对外契约」。
- 发版提交即发布记录（`chore(release): vX.Y.Z`），已发版本不可重发（同版本号构建幂等失败）。
- 发布单一路径，只有发版脚本能 deploy 或 publish，执行前确认。

> 版本锚点：发版记录以 `chore(release): vX.Y.Z` 提交加 CHANGELOG 为准；`version plan` 缺省基线取最近发版提交，显式基线用 `--base` 或 `--current`。禁 bump 未发布，版本号、CHANGELOG、制品库版本必须对齐。

## 无发版脚本：同一标准

暂无发版脚本或 CI 的项目不降级，仍走同一标准：

- 开发期：版本字段冻结；完成用户可感知增量时登记功能点，不按提交记。
- 发布点：`nexusops-plugins version plan` 给建议 → 用 `version apply` 写版本（或标准命令 `mvn`、`pnpm`）→ Unreleased 归位 → 发版提交 `chore(release): vX.Y.Z`。
- 不逐改动 bump：版本号只在发布点写，冻结门禁始终 `version check --mode freeze`。
- 上了发版脚本或 CI 后，写盘与提交交给脚本，流程不变。

## 适用形态分档（先认形态，再选工具）

| 形态 | 版本怎么管 | CLI 参与 | 版本锚点 / 门禁 |
| --- | --- | --- | --- |
| 产品库、基础组件 | SemVer 是兼容契约 | `version plan` 与 `version check` | 发版提交 + CHANGELOG |
| 持续部署服务、应用 | 发布 = deploy，版本号可省 | `version plan`、`version deploy` | 构建身份 `X.Y.Z-<sha>` |
| 前端 monorepo | release-please 逐包管理 | CLI 不参与逐包版本 | release-please 产 release PR |
| 无发版脚本 | 开发期冻结，发布点写版本 | `version plan` 给建议 | 发版提交锚点 |

形态是第一步：先确认项目属于哪档，再决定用不用 CLI、装不装门禁。产品库与基础组件用 `version check --mode freeze` 做冻结；持续部署服务的构建身份 `X.Y.Z-<sha>` 已够，不装 release 门禁；把某一档的默认值套到另一档，会出现「版本和发布对不上」的别扭感。

## 多模块版本布局与一致性

### 布局选型：`${revision}` 锁步（推荐）与字面版本（存量）

- `${revision}` 锁步（Maven 3.5+ CI-friendly versions）：父 pom `<properties><revision>` 唯一声明，全部模块 `<version>${revision}</version>`，模块间依赖 `${project.version}`，一处升、全部自动跟，「parent ref 漏跟」结构性消灭，`version check --pom-sync` 只对字面版本布局有意义。
- 字面版本（存量布局）：模块 `<version>` 写死，一致性靠 `version check --pom-sync` 提交前拦（判定细节 `nexusops-plugins explain version-pom-sync`）。

### 两类版本耦合别混（字面布局下的漏跟根源）

| 耦合 | 是什么 | 能不能消掉 |
| --- | --- | --- |
| Maven 继承 parent ref | 父 pom 版本变了，子模块 parent 必须跟 | 绕不开，只能自动化 |
| 依赖版本属性 | 子模块版本与父属性是同一事实两处声明 | 能消掉，引用父属性单真相源 |

Maven 继承 parent ref 是机制层耦合，不一致要么编不过，要么静默解析到本地仓旧父；锁步仓用 `${revision}` 自动跟，字面仓靠 `version check --pom-sync` 拦。依赖版本属性是双真相源，漏一处下游 dependencyManagement 静默解析旧版；模块 `<version>` 引用父属性后改版本只动一处。

> 不是「子迭代→父迭代」的级联：父 pom 自身版本（聚合器）独立于各模块版本，不因某模块改动而 bump，只在框架层或依赖管理本身变化时升。

### 版本变更位置参照（发版脚本与无脚本标准命令都用）

- Maven `${revision}` 布局：只改父 pom `<properties><revision>`，命令 `mvn versions:set-property -Dproperty=revision -DnewVersion=X -DgenerateBackupPoms=false`。禁 `versions:set`，它对 `${revision}` 布局支持不完整，会把子模块 parent ref 的 `${revision}` 改写成字面量，破坏锁步布局。
- Maven 字面布局：改动模块自身 `<version>` 和父 pom 对应 `<xxx.version>` 属性两处同步（同一事实），父 pom 自身升版则全部子模块 parent ref 同步。
- 下游仓：被引用模块发新版后，下游对应版本属性同步升到新版本，传递依赖无需显式版本属性，但需确认传递链解析正确。
- 前端（package.json）：改动包的 `version` 字段，package.json 是版本唯一声明。lock 不是版本文件：pnpm 或 yarn lock 不含应用自身版本、bump 后不变；npm 的 package-lock.json 含应用版本，残留旧值属漂移但不影响构建，重生成或忽略均可。
- 浏览器扩展（manifest.json）：改动 `version` 字段。

### 验证（发版与发版后）

- 发版脚本跑通：compute → 功能点归位 → 写版本 → release → publish 各步成功（本地 dry-run 先预览）。
- 被引用模块新版本产物可拉取（deploy BUILD SUCCESS），下游编译解析到新版本、无旧产物残留。
- 容器重建后启动无 `FileNotFoundException` 或版本冲突。

## 前端 monorepo（pnpm）：release-please

- release-please（manifest 模式）：直接消费 Conventional Commits，合并进主分支后自动开 release PR（逐包版本与逐包 `CHANGELOG.md` 全算好），合并即发版。AI 复核 release PR 的版本与 CHANGELOG 后合并（无合并权限时请人合并）；本地可跑 `npx release-please release-pr` 或 `github-release`（与 CI 同一工具）。
- 单选理由（对 CHANGELOG 维护最省）：从已有提交推导、零附加物，团队规范产出的提交就是版本与 CHANGELOG 的直接输入，CHANGELOG 维护零额外负担；release PR 是版本内容的透明复核点，AI 可直接推进。
- 不选 Changesets：意图制要求每次改动附带一个 changeset 文件，AI 高频提交下是持续摩擦（未来确需逐包 bump 意图精控再引入）。
- 不选 semantic-release：monorepo 支持弱，且把 publish（不可逆对外发布）也全自动，跳过 major 与 publish 的人工确认护栏。

## Java 多模块：`${revision}` + flatten-maven-plugin

- 布局按「多模块版本布局与一致性」的 `${revision}` 锁步，必配 flatten-maven-plugin（`updatePomFile=true` 加 `flattenMode=resolveCiFriendliesOnly`，flatten 绑 process-resources、flatten.clean 绑 clean），否则 install 或 deploy 出去的 POM 带占位符，下游解析失败。
- 日常构建：`mvn -Drevision=X.Y.Z-<sha>` 注入构建身份（或保持 `-SNAPSHOT` 加镜像 tag 带 sha），只 `install` 或打镜像、不 deploy，deploy 是发版动作，非 SNAPSHOT 构建号产物是不可变 release，逐提交 deploy 会污染制品库。
- 镜像 tag 用 `X.Y.Z-<sha>`，构建产物天然可追溯到 commit。
- 发版走「版本变更位置参照」的 `versions:set-property` 路径与「发版期（AI 发起，项目执行）」的参考流程，由项目脚本或 CI 执行。

## 功能点变更记录与发布说明（记录层）

记录内容边界、翻译方法、格式模板与变体见 [changelog.md](changelog.md)，本文件只管版本时点：开发期在 `## [Unreleased]` 按功能点登记（不写版本号），发版时用 `version plan` 的提交清单核对有没有漏记产品可见改动，再一次性归位为版本节；一个发布单元一份 CHANGELOG。CHANGELOG 语气与格式可由项目根 `CHANGELOG_STYLE.md` 定制。
