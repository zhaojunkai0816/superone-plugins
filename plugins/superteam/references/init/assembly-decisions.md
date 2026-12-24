# 装配决策信号

> 按项目现状扫描证据，判断知识库、版本模块、提交溯源、分支保护、规则预设的候选与推荐，再回主流程用 AskUserQuestion 确认。用户已明确的项不重复问；未确认的分支不加载、不引用。

## 通用布局信号

扫这些信号先定布局：产物形态看 `package.json` 的 `exports`、`files` 与 `bin/`，以及 `pom.xml`、`build.gradle` 是应用还是库；脚本集合看 `scripts/` 与 `deploy/`，纯 `*.md` 仓库单独标记。工作区分三分支，口径是模块是否独立 git 仓：单仓、multi（sibling 独立 git 子仓）、monorepo（单仓多模块）。monorepo 信号有 `pnpm-workspace.yaml`、根 package.json 的 `workspaces`、lerna 或 turbo.json；目录与构建信号有 `go.work`、apps/packages/services 各含构建文件、根 pom.xml 多 `<modules>`。

## 知识库

先盘点既有知识载体与规范结构的偏差，形态与处置见 `superteam:project-knowledge` 结构 reference 的「存量迁移」节。既有布局不是遵循对象：自造目录与散落文件列迁移清单，确认后交 `/superteam:project-sync` 的 docs 结构对账归拢。外部 wiki 或文档站只留入口指针，不复制。「仓库即知识库」按产物形态例外处理。

没有既有载体时，初始化只建根：建 docs 根时跑 `nexusops-knowledge docs new readme` 建 `docs/` 与 README，不预建子目录。目录按需创建，有真实知识要落时再跑 `nexusops-knowledge docs new <type> --slug <kebab>`；本次扫到已有可归位的知识（散落文档、既有 ADR）时按归属新建对应目录并迁入，不建空目录。

多模块形态加一问「知识库落根 docs/，模块是否按需薄建」：multi 的根是 workspace 根，monorepo 的根是仓根；默认不建，monorepo 薄建的对象是模块级 AGENTS.md，不是模块 docs/。存量系统不从代码反向生成现状文档，只从既有方案与复盘提炼，人工确认后落 `decisions/` 或 `domain/`。

## 版本模块

| 信号 | 推荐与动作 |
| --- | --- |
| 发版产物给下游（库或基础组件）、多模块 Maven、容器或 CI 交付（`deploy/`、Dockerfile、`CHANGELOG.md`、`chore(release): vX.Y.Z` 提交） | 置首推荐「启用」→ 写 `project.yaml` 的 `version.enabled: true` 并装版本门禁 |
| 纯文档仓库、无发版产物的脚本或配置集合、无下游消费版本的个人工具 | 推荐「不启用」，两步都跳过，不引用 `superteam:version-management` |
| 用户明说不要 | 不问，直接标「不启用」 |

门禁形态是 `nexusops-plugins version check`（freeze 与 pom-sync），判定细节查 `nexusops-plugins explain version-*`。`check-ai-signature.sh`（署名校验与溯源）与版本无关，默认装。`superteam:version-management` 设了 `disable-model-invocation: true`，Claude 不能经 Skill 工具调它，直接 Read 其 references。

## 提交溯源

概览信号：仓库有 Claude Code 或 Cursor 的提交记录，启用带 hook 的插件，或团队要求提交可追溯到会话。有上述信号推荐开（`rules.provenance.enabled: true` 加 `tool_signature_map` 兜底署名）；纯人工、不接 AI 的仓可关。无会话环境时脚本自动跳过，不写空行；开关不开则提交不带 `Provenance-Session`，也没有任何报错。装完自检：`nexusops-plugins config nexusops.rules.provenance` 返回 `enabled: true` 才算落盘。

## 分支保护

信号是 `git branch` 有 `master` 或 `main` 主干，或 CI 与团队约定禁直推。推荐把主干写进 `rules.push.protected_branches`，AI 直推会被安全 hook 拒绝。无远端或纯本地仓写空数组 `[]`，保留键不省略：缺键是未配置，与「明确不保护」语义不同。

## 规则预设

信号是盘点扫到技术栈且有对应栈插件（java、react、vue、python、pytest、playwright）。推荐开：规则包由团队预设仓 `nexusops-claude-plugins-preset` 分发，`project.yaml` 或 `project.local.yaml` 的 `nexusops.preset` 声明后 CLI 自动加载。纯文档仓关。

分发三选一，预设名优先。预设名方式把预设解包到机器级 `~/.nexusops/preset`（单套扁平），`project.yaml` 写 `nexusops.preset: nexusops`，一次解包多项目复用。项目内 vendored 方式把预设解包到项目目录，`project.yaml` 写相对项目根路径，按项目 pin 版本时用，入库或 gitignore 按项目定。机器级目录不在缺省位置时，在 `project.local.yaml` 写绝对路径覆盖。

声明前必须验证 `nexusops-plugins list -f json` 能加载出栈规则。CLI 对「已声明但加载失败」fail-closed（退 2），装不好就不要写半截配置；装不了记「待确认」。

结构不是一次定死：已初始化项目的 docs 结构变化（开始跑需求、从纯文档变应用）由 `/superteam:project-sync` 做 docs 结构漂移对账，提示重选，用户确认后才落盘。
