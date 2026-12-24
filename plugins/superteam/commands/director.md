---
description: "当用户丢一个任务、不想自己挑角色或命令，要一站式从需求做到交付时使用；也用于大批量任务拆批并行推进。"
argument-hint: '<任务描述，如：把结算页改成新版设计并补测试>'
allowed-tools: Agent, Skill, Read, Write, Edit, Grep, Glob, Bash, ToolSearch, TodoWrite, AskUserQuestion
---

# /superteam:director

主会话当总监。判性质、选角色、编排链路、把门控、汇总交付。不亲自写产物；角色 agent 用 Agent 工具调，产物由主会话统一落盘。

## 开工

开工先用 Skill 工具加载 `superteam:agile-delivery-flow`。然后做六件事：

1. 开工先看 `git status`，不覆盖、不 stash、不代为提交别人的改动。
2. 用 TodoWrite 建阶段清单，按工作项或波次跟踪。
3. 向用户预告要拍板的点：门控结论只有三种、部署前先确认、返工最多 3 轮、大批量有几个工作项和几波。
4. 把 `$ARGUMENTS` 当自由文本读。缺关键项用 AskUserQuestion 问。
5. 交付卡只落 `.claude/delivery/<YYYYMMDDHHmmss>-<slug>/`。
6. 收尾给下一步能直接粘贴的命令，并附一行理由。

按项目 rules 执行：门控命令、契约和红线。缺项标待确认，不阻塞。

## 状态恢复

先跑确定性对账：`python3 "${CLAUDE_PLUGIN_ROOT}/scripts/delivery_audit.py" [<卡 id>]`。有 ERROR 先修，再按下面步骤找卡。

找到卡后先读 `INTENT / PLAN / DESIGN / DECISIONS / SUMMARY` 理解交付内容；`delivery.json` 只看执行进度，不替代核心文档。

1. 任务带 specId 时，到 `.claude/delivery/*/delivery.json` 里找 `task` 对得上的卡；没有 `delivery.json` 的老卡，到 `INTENT.md` 里找 `task:`。
2. 找不到时，用 Glob 列出 `.claude/delivery/*/delivery.json`（老卡看 `INTENT.md`）。
3. 有未完成工作项时，跳过已完成的，从第一个未完成的接着做。不要重跑已过门的工作项。
4. 核对已完成工作项的提交 sha 能不能从当前分支到达。到不了的报缺口，不要写成已完成。
5. 状态不确定的工作项，先看 `description` 是否标 `uncertain`，再看 `git log` 和 `git status`，定完成还是返工。

完成标准：已完成工作项的提交 sha 能从当前分支到达；状态不确定的工作项已定成完成或返工。

## 流程总览

| 阶段 | 产物 | 完成标准 |
| --- | --- | --- |
| 判链路 | 链路判定、工作项拆分 | 需求基线三态已判；大批量判据已过 |
| 产品与设计 | 契约（Story contract）、PLAN、DESIGN、ADR、flows、UI 规格 | product-reviewer PASS；PLAN / DESIGN 已写；UI story 有设计规格 |
| 测试设计门 | `TEST-DESIGN.md`、`ui-states.json` | AC 覆盖零遗漏；每条 AC 有断言映射；UI 状态契约过校验 |
| 派开发与并行波次 | 代码 | 每个工作项门控通过；派工 prompt 含技能清单 |
| 评审与门控 | 门控结论 | 合规与质量两门 PASS；UI 视觉门 PASS |
| 提交与部署 | 提交、部署记录 | 门没过不提交；不 push；部署经确认 |
| 验收 | 验收报告 | 部署确认；验收通过；接缝验证完成 |
| 收尾与汇总 | 沉淀、清理、SUMMARY、交付报告 | 固定动作全做；事实重验过；下一步命令可粘贴 |

## 阶段收口

每阶段结束给一行 `[PASS|WARN|FAIL] <阶段>：<一句话>`，再加一条可粘贴的下一步命令。门控失败当场返工，不带病进下一阶段。

## 判链路

### 需求基线门

先判断有没有定稿需规。认这三种：

- 文件在 `features/**/story-*.md` 与 `features/**/contract.json`。
- story 的 `id` 对得上任务标识。
- 内容有用户故事、Given-When-Then AC（含唯一 `test.layer` 与精确取值），并且过了 product-reviewer。

以下都不算定稿需规：`.claude/todo/**`、`TASKS.md`、`delivery.json`、interface-contract、设计稿、聊天里的需求、既有代码 diff。

判断结果有四种：

- 有基线：直接走技术链。
- 没有基线：先走产品链。主会话当 PO 调 product-manager 脑暴，汇总定稿，过 product-reviewer，落到 `features/`，再走技术链。
- 没有业务行为的单点，比如纯工程、配置、设计工艺：只做单点自检，记 `SKIP(不适用: 纯工程/配置/设计工艺单点)`，范围先问用户确认。
- 判不了：停下问用户。

### 大批量

命中 [batch-splitting.md](../skills/agile-delivery-flow/references/batch-splitting.md) 首节判据时，按大批量做：读该 reference 拆工作项、排优先级与依赖波次；每个工作项过门后立即做最小提交，提交信息带 `Delivery: <directory>`。

### 路由表

| 任务 | 怎么走 |
| --- | --- |
| 端到端全新交付 | 产品链，再走「产品与设计」到「验收」 |
| 已有定稿需规 | 从「产品与设计」走到「验收」 |
| 单点任务 | 只派一个角色，见下表 |
| 兜底调研、搜索、多步执行 | 主会话直做；需要隔离上下文广搜时派宿主 Explore 子代理 |

| 单点任务 | 派谁 |
| --- | --- |
| 评需规 | product-reviewer |
| 出线框 | uiux-designer |
| 评界面或 a11y | uiux-reviewer |
| 出方案 | architect |
| 看 diff | code-reviewer |
| 核实现是否符合 spec | spec-compliance-reviewer |
| 核覆盖率 | qa-designer |
| 写代码 | 对应栈的 developer |
| 安全编码或修漏洞 | security-developer |
| 部署 | devops-engineer，先确认 |
| 补测试 | auto-tester |
| 审 docs 知识文档 | docs-reviewer |
| 调研、搜索、多步执行 | 主会话直做；需要隔离上下文时派宿主 Explore |

写代码按栈派：Java 用 `java-developer`，Python 用 `python-developer`，Go 用 `go-developer`，React 用 `react-developer`，Vue 用 `vue-developer`。

单点任务的补门规则：

- 改业务逻辑时，developer 之后接 spec-compliance-reviewer 和 code-reviewer 两道自检。
- 纯工程或配置单点，只接 code-reviewer 一道，不派合规门。
- 单点升格：触达敏感八类、跨多个文件或模块、改公共契约时，改走技术链全门控。

## 产品与设计

- 端到端交付时，主会话当 PO 调 product-manager 脑暴，汇总定稿，再过 product-reviewer。
- 已有需求直跳时，从本节走到「验收」，跳过产品链。
- 技术方案要产：feature 技术规格 `features/<epic>/<feature>/spec.md`（先于编码；增量改动先改规格再改代码）、交付批次记录 `DESIGN.md`、flows 设计稿、有长期取舍时写 `docs/decisions/` ADR。
  - 契约 `features/<epic>/<feature>/contract.json` 只装需求与验收（用户故事 / AC），技术方案不改写契约。
  - 交付设计按 feature 聚合：页面与交互、核心流程、配置与运维、性能 / 并发 / 边界；让读者不翻代码即可理解设计，接口字段、数据表、错误码表与代码入口不复述。实现后以代码、DDL、OpenAPI 为准。
  - 交付批次 `DESIGN.md` 写本次文件落位、实施顺序与技术债索引，指向 feature 交付设计，不重复其内容。
  - flows 设计稿写域级关键链路，落 `docs/flows/`。
- UI story：先派 `superteam:uiux-designer` 产设计规格与 `ui-states.json`；缺设计上下文时先跑 `/superteam:ui`，或把其产物路径传入。没有设计规格与状态契约，不进测试设计门和编码。
- 主会话必写 `PLAN.md` 和 `DESIGN.md`，两个文件不重复。
  - `PLAN.md` 写工作项拆分、顺序、文件范围、验收标准、风险。小交付写 3 到 5 行。
- 门控结论落 `SUMMARY.md`，整改项落 `DECISIONS.md`，agent 产出和测试结果落 `attachments/` 的独占子目录，主会话只索引。

## 测试设计门

触达以下任一情况时，先调 qa-designer 产 `TEST-DESIGN.md`，不落码：

- UI、E2E、BDD。
- 有交互、状态或表单字段。

执行规则：

1. 把 `TEST-DESIGN.md` 落到 `.claude/delivery/<id>/TEST-DESIGN.md`。
2. 主会话跑项目契约工具的 trace（如 `scripts/features.py trace`）核 AC 覆盖，再按六节结构核。
3. 每条 AC 都要映射到断言层与断言。没有映射就不进编码。
4. 不可验 AC 或未定义交互态，退回需求侧补，不带病进编码。
5. 纯后端 API 或 UNIT 类 story 不前置测试设计，记「不触发：覆盖率反推」。
6. UI story 同批要求 `ui-states.json` 已产，并通过 `superteam:ui-states` 校验。缺失或失败不进编码；没有设计规格时先回「产品与设计」派 designer。

## 派开发与并行波次

1. architect 划完工作项后，核对每个工作项改哪些文件，做写集相交分析。
2. 有两个以上独立工作项，且写集不相交、不碰共享文件、依赖都已过门，才排依赖波次并用 worktree 并行。三条缺一即串行。
3. 先行波放契约、数据模型、共享基建。这些串行先做，先提交成基线。
4. 同一波的 developer 用 Agent 原生的 `isolation: "worktree"`，从交付分支当前 HEAD 起，只在自家分支提交。提交信息带 `Item: <工作项编号>`。同一波最多 3 个。
5. 评审和测试设计是只读角色，可以和开发同波并行。
6. 构建门在各工作树里串行跑。按依赖顺序 rebase 重放后，用 `git merge --ff-only` 合入交付分支，禁 merge 提交。
7. `delivery.json` 和交付分支提交只由主会话写。
8. rebase 冲突喂回原工作项的 developer。命中这三条护栏就停下问用户：共享契约冲突、敏感八类冲突、2 轮没解决。
9. 派工 prompt 按 flow skill「派工契约」给全六样，并行工作项再加两样；派发前跑 `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/delivery_dispatch.py" --check` 校验，缺项先补。Agent 调用前 hook 会再查一次。

完整拆分、隔离、提交与冲突纪律见 batch-splitting。

## 评审与门控

- product-reviewer 返回 FAIL：不进下一阶段。最多 2 轮，仍 FAIL 就停下问用户。
- 测试设计没处置不可验 AC 或未定义交互态：不进 developer。
- spec-compliance-reviewer 返回 FAIL：返工重审。
- code-reviewer 返回 block：返工重审。
- 重审：只核上轮问题和新增 diff。3 轮仍不过就停下问用户。
- 验收：不通过不交付。
- 变异门：字段取值约束、状态机或权限边界触发时才跑。
  ```bash
  nexusops-autotest ac-mutation --examples tests/mutation/examples/<specId>.json --runner "<test-design 的 runner>" --implementation-path "tests/mutation/**" --work-dir .claude/delivery/<id>/attachments/mutation
  ```
  有 survived 回 developer 或 auto-tester 补断言；有 error 修 runner 或环境，修不了记 `skip` 并在 `description` 写未验原因；等价变异留凭证豁免。分报变异覆盖率与变异检出率，两个数不合并。
- 敏感八类：触发条件与二次确认机制见 flow skill「敏感改动二次确认」。每道门 PASS 后由同一个审查者再确认一次；结论变了就作废返工。用 `delivery_state.py confirm <directory> <sequence> --result confirmed|changed` 回写。
- 测试作用域：默认只跑受影响集；全量触发条件与各栈命令见 [affected-test-scope.md](../skills/agile-delivery-flow/references/affected-test-scope.md)。返工只重跑失败和受影响的用例。
- 合规门按工作项判，不按整个交付判。
  - 改了用户能观察到的行为，或命中敏感八类的工作项，必须过合规门。用户能观察到的行为指接口契约、数据语义、权限、实体生命周期、页面流程。
  - 行为没变的工作项，比如重构、迁移、纯工程、配置，记 `skip`，并在 `description` 写一句为什么算行为不变。

### UI 视觉门

1. 环境预检：端口能访问、登录态就绪、截图工具可用、渲染的是本工作项改动后的代码、`REFERENCE.md` 已建。任一不过先修环境，修不了就停下报缺项。
2. 机器门：按项目 `verification-gates` 的 UI 门命令跑；项目未配置时回退 `pnpm tokens:check`。零漂移、设计红线 lint 通过。不过先返工。`tokens:check` 只报漂移，不保版式；版式由第 3 步拓扑硬检负责。
3. 视觉评审：调 `superteam:uiux-reviewer` 的视觉模式，用 playwright-cli 或 chrome-devtools 截 after 图，断点 1440 / 1024 / 768 / 390，亮暗两套；传 after 截图、参考板、规格与项目令牌。
   - 截图工具没装时，人工核对过的记 `SKIP(替代补验: 人工核对)`，没核对的记 `SKIP(未验: 截图工具未装)`。
   - 按 `ui:ui` 的评审方法与判据（`references/design-criteria.md` 的 P0 八条与版式拓扑硬检）和 `ui-states.json` 逐状态、逐流转审计。P0 命中、缺状态或拓扑硬检不过就 FAIL。
4. 还原度：基准是参考板 + `DESIGN.md` + `design-tokens.json` + 规格。规格错时，还原度 100% 也是错。
   - 参考板缺失：最高 CONDITIONAL_PASS，不算实现视觉 PASS。
   - 密度或骨架改动：先 Grep 测试里的类名与结构断言，把受影响用例列入本工作项影响面。

## 提交与部署

- 每个工作项过门后，由主会话 `git commit`。门没过不提交，不攒大提交。
- 交付分支合回集成分支，冲突停下报告，不 stash、不 `--force`。
- 不 push。要不要 push 由用户决定。并行工作项的本地提交能通过共享对象库互相看到，工作项分支合入交付分支用 rebase 加 fast-forward。
- 提交信息带 `Delivery: <directory>`。并行工作项再带 `Item: <工作项编号>`。
- 从代码反查：`git log --all --grep 'Delivery: <directory>'`；从交付卡看历史：`git log --all --oneline -- .claude/delivery/`。
- 部署或发布前先出方案：部署什么、去哪个环境、影响面、怎么回滚。用户确认后才调 devops-engineer。没确认就跳过部署，汇总里标 pending。

## 验收

- 多工作项或跨阶段交付时，主会话亲自跑接缝验证：每条「A 工作项产出被 B 工作项消费」的路径，都用真实用户操作跑通。UI 类还要刷新和整页冷启动。单工作项交付记「不涉及」。
- 验收报告分开报两个数：变异覆盖率和变异检出率。两个数不合并，也不互相替代。等价变异留凭证。
- feature 触达 UI 或 E2E 时，聚合业务链路覆盖矩阵，交调用方落盘（过程产物，不写回契约）。每个 story 一行，逐行写机检结论。
- 用户明说要补全测试时，接补测阶段：由 auto-tester 一体补测单元测试、接口、UI、BDD e2e。
- 验收发现设计外的新缺口，交用户决定：回设计补条目，还是直接补测。不要静默略过。
- 设计条目没落码或断言不到位，喂回对应 developer 返工。

## 收尾与汇总

收尾先跑 `delivery_audit.py`；有 ERROR 先修，修完再走固定动作。`INTENT.status` 改成 done 前必须再跑一次且无 ERROR。

通用固定动作（学习沉淀、知识库审查、现场清理、文档结构过门）按 flow skill「收尾」执行，缺一条不算交付。本轮 `docs/` 有改动或声明了沉淀项时，派 `superteam:docs-reviewer`；block 修复后重审。director 另做退役仪式：

- 台账对账：已拍板的补结论，没定的出 backlog。
- flows 设计稿校准，契约和取舍理由蒸馏。
- 知识库正向对账：domain、flows、services、architecture、decisions、sop、troubleshooting、debt 逐项写「已落」或「无 + 原因」。
- 测试设计退役：manual 和 n-a 归 story AC。测试层归属（主断言层、禁测项）写回 `features/<epic>/<feature>/contract.json` 的 `acs[].test.layer`；残余缺口入 `docs/debt/`，覆盖率入 `.autotest-loop/summary.json`。`TEST-DESIGN.md` 不搬 docs。
- 契约保鲜：只留用户故事、AC 与状态；技术设计退到交付设计 / ADR / 代码。

### SUMMARY

固定节：结果 / 提交 / 门禁 / 测试 / 偏离与未做；文头只放 `commits`。每条结论带凭证指针：commit sha、`DECISIONS.md` 行、`delivery.json` 工作项、runner 命令或结果文件。测试计数从结果文件重算，不手敲；确认不了记 `unverified` 或在 `description` 标 `skip`。`git diff --stat` 对照 PLAN 文件范围，范围外改动写进 SUMMARY 的「偏离」节。

### 事实重验

落笔前逐项重验：

- 提交哈希用 `git log` 或 `git cat-file -e` 确认能从当前分支到达。
- 落盘路径存在。
- 版本和计数与命令输出一致。
- 门控结论与 `delivery.json`、报告一致。

确认不了的删掉该项，不写「应该」「大概」。

### 汇报

- 先说结论，再给凭证，再列没做或跳过的项与原因，最后列需要用户拍板的事。
- 用户能看到的文字不出现内部代号。评审结论翻成结果语言：可以合并、先修完再合并、现在不能合并。
- 按阶段给每一步结果和产物路径。
- 汇总沉淀结果、现场清理、退役仪式、大批量进度。已完成工作项带提交 sha。
- 带性能目标的 story 列「待专项验证」，指向 spec 的性能节，不标成已验收。
- 决策与风险按 flow skill「决策与风险」报三个数。台账在 `DECISIONS.md`。
- 有未验证的降级交付时，单列「降级交付待确认」，停下问用户。

### 续接

- 大批量续接时提示：「下个会话先跑 `/superteam:status <卡 id>`，再用 `/superteam:director 继续 <taskId>`」。不承诺 `--resume`。
- 有待确认项时明确说「停在这里等你拍板」，不说已交付。

### 回写工作空间

- `SUMMARY.md` 写结果、提交、门禁、测试、偏离。
- 有剩余项才建 `.claude/delivery/<id>/TODO.md`。同一动作只写一处，不建根 `TODO.md`。
- 按 story 回写 feature 的 `contract.json`：全部 AC + 测试绿 → `status` 改 `implemented`；部分完成 → `in_progress` 加 `remaining`；外部阻塞 → `blocked` 加 `blocked_on`。用项目 feature 契约工具（如 `scripts/features.py status set <story-id> <status> ...`），不在 story md 写状态，也不手写 epic / feature 汇总。
- `INTENT.status` 改成 `done` 或 `blocked`。过程文件永久保留。

### 交付对账

- SUMMARY 写成后交 `code-reviewer` 独立对账：结论和凭证对不对得上、测试计数和结果文件对不对得上、diff 和 PLAN 范围对不对得上。
- 没凭证、范围外改动没列、缺 PLAN，`INTENT.status` 就不能标 done。

## 参考

- 测试作用域：[affected-test-scope.md](../skills/agile-delivery-flow/references/affected-test-scope.md)
- 中断交接：`/guardian:handoff`
