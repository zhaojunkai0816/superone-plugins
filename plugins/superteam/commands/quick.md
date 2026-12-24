---
description: "当改动 10 个文件以内、单栈或前后端各一处小改、不新增接口契约或表结构，且不想走需求设计链时使用。"
argument-hint: '<要改什么，如：给订单列表加导出按钮>'
allowed-tools: Agent, Skill, Read, Write, Edit, Grep, Glob, Bash, ToolSearch, TodoWrite, AskUserQuestion
---

# /superteam:quick —— 轻量直做

小改动不走角色流水线。主会话自己按「架构 → 实现 → 测试」三节点做完：每个节点加载对应栈 skill，自己出方案、改代码、跑门控。收尾派一次独立审查。

## 开工

- 先用 Skill 工具加载 `superteam:agile-delivery-flow`。
- 不跑产品链：不调度 PM 和 product-reviewer，不产需规，不跑合规门。
- 工作空间、状态文件、测试作用域、上下文预算按 `agile-delivery-flow` 执行。
- 用 TodoWrite 按三节点加收尾建清单。进入某节点标 in_progress，完成标 completed。
- 中途只在方向有分歧或高风险项时停下问。收尾给下一步能直接粘贴的命令，附一行理由。

## 流程总览

| 阶段 | 产物 | 完成标准 |
| --- | --- | --- |
| 摸现状 | 栈判定、必载 skill 清单、工作区现状 | 项目上下文已读或标未 init；栈与清单已定 |
| 架构节点 | 3 到 5 行轻量方案 | 改哪些文件、契约 / 模型是否变、风险与待确认写清 |
| 实现节点 | 代码、门控证据 | 编译 / lint / 受影响单测全绿；临时实现有账 |
| 测试节点 | 单测、受影响集结果 | 新增或改动的核心逻辑有测试；受影响集全绿 |
| 收尾 | 文档同步、决策、沉淀、清理、审查、提交 | 固定步骤全做；审查 PASS；提交落地 |

## 适用范围

同时满足以下条件才走：

- 改动 10 个文件以内。
- 单栈，或前后端各一处小改。
- 需求已经明确。
- 不新增接口契约，不改表结构或迁移。

11 到 19 个文件按复杂度判断，拿不准就转 `/superteam:director`。命中以下任一情况，停下换入口：

- 20 个文件以上、跨多个模块、大面积改动，或有 3 个以上能独立交付的工作项：转 `/superteam:director`。
- 要新增接口契约、DB 迁移、跨服务契约变更：转 `/superteam:director`。
- 需求模糊，要先定需求：转 `/superteam:design`。
- 拿不准：问用户，或按 director 走。宁可升级，不偷工。

## 摸现状

- 读项目上下文。缺失就跳过，标「项目未 init」，不阻塞。
- 跑 `git status`、`git diff --stat`、`git log --oneline -5`。确认工作区现状，避免覆盖未提交改动。
- 判断项目栈，然后读 [skill-loading-rules.md](../skills/agile-delivery-flow/references/skill-loading-rules.md)，拿本栈的必载清单。
- 结构性问题先摸清调用与影响面，再动手。

完成标准：项目上下文已读或标未 init；栈与必载清单已定。

## 架构节点

这一节点只出轻量方案，不产正式 spec。

- 已有定稿需规、story 契约或交付设计，就直接读。没有就用影响面加项目现有代码约定推方案。
- 按加载表加载本栈架构节点 skill。例如 `java:ddd-architecture` 或 `react:react-coding-style`。
- 在会话里给用户 3 到 5 行方案，写清：改哪些文件和模块、接口契约有没有变化、数据模型有没有变化、风险与待确认点。方案明确就继续实现，不额外等确认。
- 出现方向性分歧或高风险项才停下问。
- 只有需要落盘证据时才建轻量交付卡，落 `INTENT.md` 和 `PLAN.md`。其余情况不落盘。
- 方案阶段发现要新增契约、做迁移或跨多个模块，停下，建议转 `/superteam:director`。

完成标准：改哪些文件、契约 / 模型是否变化、风险与待确认点已写清。

## 实现节点

- 加载本栈的核心必载 skill。没加载不写代码。按需 skill 命中才加载，不要一次全载。
- 团队强制触发：落 Controller / Request / Vo 加载 `java:java-api-doc`；认证 / 授权 / 输入处理 / 文件上传 / 外部调用加载 `security:secure-coding`；写 / 改容器资产加载 `devops:docker`。
- 核心逻辑和修 bug 按 `tdd:tdd` 先写测试。样式、胶水、CRUD 可以先写实现，事后补测试。
- 每批跑门控：
  - 编译和 lint：命令取项目 `verification-gates.md`。项目没写就用栈 skill 给的默认命令。
  - 风险打分：人工审 diff，记 `SKIP(替代补验: 人工审 diff)`。
  - 单测：只跑受影响集，全绿才算过。
- 作用域判定和全量触发条件见 [affected-test-scope.md](../skills/agile-delivery-flow/references/affected-test-scope.md)。没写触发条件，不许跑全量。
- 门控与 SKIP 分档按 `agile-delivery-flow` 的门控结论执行；所有 SKIP 在汇总里列出。
- 触达 UI 视觉或交互的批次：
  - 按 `ui:ui` 的 `references/design-criteria.md` 过 P0 八条，并渲染真实页面检查。P0 零命中再进收尾审查。截图和未跑项写进交付说明。
  - 触达 UI 状态，比如弹窗、提交、空态、权限、跳转：按 `superteam:ui-states` 产状态清单并跑 `validate`。纯样式或文案微调免。
- 踩坑对照项目 `known-bad-patterns`。命中就返工。
- 临时实现和兼容绕行可以做，但不允许无账。现场留 `debt-<域>-<3位序号>` 标记。
  - 项目有 `docs/debt/` 台账时，用 `nexusops-knowledge docs new debt` 建详情文件。文件头和小节由 CLI 生成，不手写。
  - 没有台账时，在审查报告里列出并提示补建。不要因为「改动小」就豁免。

完成标准：编译 / lint / 受影响单测全绿；临时实现有账。

## 测试节点

- 加载本栈测试 skill，补足单测。新增或改动的核心逻辑必须有测试。纯文案或配置批次，写「该批无单测意义」。
- 触达 UI 交互面时，比如表单、浮层、权限可见性、空态加载错误态、导航回退：先枚举交互面再落码。
  - 枚举方法按 `autotest:pytest-autotest` 的 `references/case-design/ui.md`「交互面清单」节。
  - 清单在会话里给，不产设计文档。纯展示、文案、样式微调免。
- 改接口或改 UI 的测试，加载 `autotest:pytest-autotest`。
- 跑受影响用例，不跑全量回归。接口按受影响用例或 marker，UI 按受影响 spec。全量触发条件见 [affected-test-scope.md](../skills/agile-delivery-flow/references/affected-test-scope.md)。
- 命中热点路径或有性能目标时，在交付说明里列「待专项验证」，并指向交付设计的性能节。
- 长日志和大量输出落盘再引用，按 flow skill 的上下文预算做。

完成标准：新增或改动的核心逻辑有测试；受影响集全绿。

## 收尾

固定步骤，缺一条都不算交付。

中断例外：任务反复失败没进展、会话要断、guardian 提示失败循环，或上下文到了交接水位，就不硬凑交付。先运行 `/guardian:handoff` 写交接文件，落 `.claude/handoff/`。「已排除的假设」「Do not」必填。

### 同步文档

- 改动让项目文档失效时，比如接口、命令用法、配置项、架构约定、README 说明，同批更新对应文档。落点读项目 `AGENTS.md` 的「文档落点」。
- 更新或新建的文档过可读性：单块不超过 500 字、列举用列表、标题不跳级。
- 有 `docs/` 时跑 `nexusops-knowledge docs check`。
- 需规或 story 跟实现漂移，不在 quick 里擅自改。如实列出，建议转 `/superteam:director`。没碰文档写「无文档同步项」。

### 自检

- 核心 skill 已加载，规范自查能指出 skill 名和条目。
- 每批门控证据齐全，写明作用域和命中原因。跳过的批次写 `SKIP(不适用)` 和理由。没把 SKIP 当 PASS。
- 没拿无触发条件的全量构建或全量测试代替受影响集。返工只重跑失败和受影响用例。
- 注释自包含，没有轮次、拍板这类过程痕迹。
- 没偏离架构节点定的方案，没夹带方案外改动。

### 独立审查

- 用 Agent 工具调 `superteam:code-reviewer`。传任务描述、`git diff`、改动清单。建了交付卡就附 `SUMMARY.md` 和证据路径。
- code-reviewer 判 block 就返工。改完重跑门控再送审。最多 3 轮仍 block，停下问用户，不提交。
- 本轮改了 `docs/`，同时派 `superteam:docs-reviewer`，可以和 code-reviewer 并行。没改 docs 记「无文档同步项」。

### 提交与汇总

- 审查 PASS 后，主会话做最小 `git commit`，不 push。提交信息用中文，按 conventional commits 写。
- 署名和会话 id 由宿主或提交钩子注入。不手写，也不剥除。
- 用 `git log -1` 确认提交真的落地，才算完成。没落地就如实报失败。
- 建卡门槛：需要长期留档或改动面接近 quick 上限时，先找已有卡复用，没有就新建 `.claude/delivery/<id>/` 加 `INTENT.md` 和 `PLAN.md`。
- 建了交付卡就在提交前跑 `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/delivery_audit.py"`；有 ERROR 先修，不带着 ERROR 提交。
- 建了交付卡，提交带 `Delivery: <directory>` trailer；`attachments/` 由项目 `.gitignore` 排除，草稿不入 git。
- 收尾写 `SUMMARY.md`：结果 / 提交 / 门禁 / 测试 / 偏离与未做；每条结论带凭证指针。门控结论落 `SUMMARY.md`，整改项落 `DECISIONS.md`，草稿落 `attachments/`，凭证是 commit + 可复跑命令。
- 汇总按顺序给：改动清单、各节点验证结果、文档同步结果、审查结论。决策与风险按 flow skill 报三个数。有未确认项或未验证的降级交付，说「停在这里等你拍板」，不说已交付。

## 边界

- 不产需求，不跑产品链。不调度 PM 和 product-reviewer，不产需规。
- 架构、编码、测试由主会话做，不派角色 agent 干活；只派 code-reviewer / docs-reviewer 独立审查。
- 不跑 devops 部署。用户明确要求部署时，单独调 `@superteam:devops-engineer`，先出方案并确认。
- 不跳门控，不攒大提交，不 `git push`。
- 不留过期文档。改动触达的文档同批更新，不许只列漂移。
- 不省收尾固定步骤。文档同步、决策与风险、知识沉淀、现场清理，缺一条都不算交付。
- 不超轻量边界。上下文吃紧或改动超过判据，就停下说明，建议转 `/superteam:director`。
- 引用项目内文件一律用 markdown 相对链接。禁绝对路径，禁用行内代码包真实路径。
