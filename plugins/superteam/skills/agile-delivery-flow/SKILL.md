---
name: agile-delivery-flow
description: "入口命令主会话的交付编排纪律：交付卡与对账、门控结论、上下文预算、敏感改动二次确认、收尾与派工契约。"
user-invocable: false
---

# 交付流编排纪律

本 skill 服务入口命令的主会话，不服务角色 agent。角色侧契约见 `agile-agent-protocol` 与各 agent md。

- 术语、字段与枚举：读 `references/terminology.md`。
- handoff 集成与无人值守边界：读 `references/handoff-integration.md`。
- 起跑、续接：先跑 `delivery_audit.py`（`${CLAUDE_PLUGIN_ROOT}/scripts/`）。
- 命中大批量：读 [batch-splitting.md](references/batch-splitting.md)，判据在首节。
- 跑测试前：读 [affected-test-scope.md](references/affected-test-scope.md)。
- 摸栈、编码前：读 [skill-loading-rules.md](references/skill-loading-rules.md)。
- 交付卡、门控、预算、敏感改动、收尾、决策、派工：本文。

## 交付卡以机检为准

交付核心文档是 `INTENT / PLAN / DESIGN / DECISIONS / SUMMARY`；`delivery.json` 只跟踪执行状态（工作项、门控、提交、凭证）；`TASKS.md` 由脚本生成，人只读。没有 `delivery.json` 的卡按老模式读 `INTENT` / `TASKS.md`，不迁移。

写入口只有 `scripts/delivery_state.py`：

```bash
delivery_state.py set <directory> <sequence> --status ... --commit ... --gate compliance=pass ...
delivery_state.py set-delivery <directory> --status ... --reference ...
delivery_state.py confirm <directory> <sequence> --result confirmed|changed
delivery_state.py rework <directory> <sequence>
delivery_state.py render <directory> [--check]
delivery_state.py show <directory>
delivery_state.py handoff <directory>
```

交付卡必备：

- 核心文档：`INTENT.md` 必有，代码交付加 `PLAN.md` + `SUMMARY.md`；`DESIGN.md`、`DECISIONS.md`、`TODO.md`、`PRODUCT.md`、`TEST-DESIGN.md` 按需。
- 跟踪账本：新卡加 `delivery.json`；大批量必有 `items`。`directory` 与目录名一致；工作项 `sequence` 卡内唯一；`commit` 存 40 位完整 SHA。
- 根目录只放上述文件与 `attachments/`、`design/`、`proposals/`；设计草稿放 `design/`，需求多方案放 `proposals/`，草稿放 `attachments/`。

文件各管一段，不互相抄：`delivery.json` 只跟踪执行状态；INTENT 管目标与边界，PLAN 管拆分与顺序，DESIGN 管怎么实现，DECISIONS 管裁定与整改，SUMMARY 管结果与叙述，docs 管长期知识。交付内容以核心文档为准，执行状态以 `delivery.json` 为准；一个事实只写一处，其他位置用链接。

起跑与续接先跑确定性对账；声明 done 前必须再跑一次。`delivery_audit.py` 有 `delivery.json` 走新规则，没有走老 Markdown 规则。退出码 0 无 ERROR，1 有 ERROR，2 用法错误。

## 门控结论

`delivery.json` 的 `gates` 只收四个值：`pass`、`fail`、`skip`、`not_applicable`。人读报告显示为 `PASS` / `FAIL` / `SKIP` / `NA`。

SKIP 分三档，写在 `description` 或 `DECISIONS.md`，不塞进门控值：

- `SKIP(替代补验: 手段)`：用别的证据补上了，可继续、可提交。
- `SKIP(未验: 原因)`：没验，不提交，停下问用户。
- `SKIP(不适用: 原因)`：本门本就不适用，写一句为什么。

所有 SKIP 在汇总里列出。跳过不等于通过，不算已过门。

## 上下文预算

按代价从低到高做，前四级不需要额外模型调用：

1. 剪无关：和当前工作项无关的探索、旁支问答，不进主线。
2. 控源头：能少拿就少拿。大范围搜索派子代理，命令输出落文件，大文件分段读。
3. 替换结果：用完的大段结果只留结论和出处，比如 `file:line`、日志路径。需要时按出处重读，不靠回忆。
4. 折叠：阶段产物落盘，比如 `TASKS.md`、`PLAN.md`、`DECISIONS.md`、交接文件。会话只留状态和指针。盘上文件才是事实源。
5. 摘要兜底：以上都做了还接近水位，走 guardian 交接，不等自动压缩。

大范围探索交子代理：

- 找代码、配置、模式在哪，做多文件归纳，跨文件取证，派调研子代理（宿主有 Explore 用 Explore，没有主会话直做）。主会话只收结论、关键 `file:line`、未确认项。
- 已知确切路径的单文件，直接 Read，不派子代理。
- 子代理 prompt 只给目标和边界，不贴大段文件内容，让它自己按需读。
- 审查、测试、架构类角色本来就跑在独立上下文。主会话不回读它们的原始探索过程，只读产物。

长输出命令，比如测试、构建、安装、E2E，按这个形态跑：

```bash
<命令> > .claude/logs/gate/<delivery>-<item>.log 2>&1; rc=$?
grep -nE 'FAIL|ERROR|AssertionError|Expected|✗|✘' .claude/logs/gate/<delivery>-<item>.log | head -n 80
tail -n 40 .claude/logs/gate/<delivery>-<item>.log
(exit $rc)
```

- 失败先看失败行，再看末尾摘要。需要堆栈就按行号 Read 日志区间，不整文件读。
- 退出码原样透传。末行用子 shell 退出，不会被管道吃掉。
- 日志路径带交付 id 和工作项编号，返工复用。门控凭证只带摘要和路径。
- 短输出一眼能看完，不落文件，不为形式而形式。
- 多步只读取证，比如批量 Grep、Read、日志统计、跨文件比对，合成一条命令流水或临时脚本一次跑完，只回结论和出处。

读文件先定位再取段：

- 大文件先看目录、大纲或符号，定位到小节再分段读取。
- 同一文件同一次任务内不反复全文读。改完只读改动附近。

交接：

- 阶段结束把结论写进交付卡或 `TASKS.md`。会话里只留下一步和文件路径。下一阶段不靠回读历史恢复状态。
- 上下文到 guardian 水位，运行 `/guardian:handoff` 写交接。
  - `What is ruled out`、`Next move`、`Do not` 必填。
  - `User ask (verbatim)` 保留用户原话和关键约束。
  - 交接引用凭证用 `file:line`、日志路径、commit，不复述全文。
  - frontmatter 填 `delivery: <directory>`；正文不复制 `delivery.json` 的状态。
  - 默认写完停下，给用户 `/superteam:director 继续 <directory>`；需要无人值守时由用户显式手动执行 `handoff.sh spawn <file>`，模型不得自行拉起。详见 `references/handoff-integration.md`。

## 敏感改动二次确认

满足任一条就触发：

- 支付、资金、计费。
- 鉴权、权限、越权边界。
- 文件上传或下载。
- 外部系统调用，比如第三方支付、短信、消息、远程服务。
- DB 结构变更或 migration。
- CI 或发布配置。
- 依赖升级。
- 删改既有公共 API。

用户明确要求时也触发，记「用户要求」。

命中时把类别写进工作项的 `sensitive`，例如 `["authentication"]`；没命中的工作项不写这个字段。

机制：

1. 常规评审门，比如合规、质量、验收，先返回 PASS。
2. 主会话向同一个审查者发第二次确认请求，附原产物、原 verdict、原凭证路径。
3. 确认请求的要求，原话写进 prompt：
   - 重新读 spec、story、契约和全部凭证，不沿用上一轮结论。
   - 逐条追溯需求、约束、边界和失败路径。
   - 重复提交没改动的结论。
   - 任何结论变化或新发现都要明说，不得为了保持一致压掉。
4. 结论没变，跑 `delivery_state.py confirm <directory> <sequence> --result confirmed`，原 PASS 生效。
5. 结论变了，跑 `confirm --result changed`：原 PASS 作废，工作项退回 `in_progress`，`rework` 加 1，按新结论返工重审。返工后重新走该门，仍受 3 轮上限约束，见 [batch-splitting.md](references/batch-splitting.md)。

交付汇总的门控栏写：`<审查门> PASS；二次确认 confirmed`。

没做二次确认的敏感工作项，按门控不完整返工，不宣称交付。

边界：

- 只对含敏感改动的工作项做，不扩散到普通工作项。每个工作项每道门只确认一次，不递归。
- 确认者必须和原审查者相同，同一会话或同一 agent 角色。换个审查者重审是重审，不是确认。
- 不替代原门。确认通过不等于重做全套审查，原门的凭证要求照旧。
- 必须要求重读基准和凭证并逐条追溯。只说「我确认」不算 confirmed。
- 结论变化是正常结果，不是审查者失误。记录下来，按新结论处置。

## 收尾

收尾先跑 `delivery_audit.py`；有 ERROR 先修。交付 `status` 改 `done` 前再跑一次且无 ERROR，并跑 `delivery_state.py render <directory> --check` 确认 `TASKS.md` 与 `delivery.json` 同步。

固定动作，缺一条不算交付；没有的项写「无」：

1. 学习沉淀：汇总各角色报告末的「学习事件候选」与自己的第一手观察。没有候选在 `SUMMARY.md` 记「本轮无沉淀项」，不加载方法论；有候选加载 `superteam:self-improving` 判定与落点，结果合并进 `SUMMARY.md` 的「学习事件候选」节后落既有载体。
2. 知识库审查：本轮 `docs/` 有改动或声明了沉淀项，派文档审查角色；block 修复后重审。没有记「无知识库审查项」。
3. 现场清理：清点 worktree 与临时分支。已合回、可清理且无未提交改动的，确认后移除；其余等用户决定。没有记「无清理项」。
4. 文档结构过门：有 `docs/` 时跑 `nexusops-knowledge docs check`，ERROR 必须为零。

学习事件候选的口径：

- 五类：被纠正（correction）、被排除（refuted）、已验证（verified）、证据不足（insufficient）、已过时（outdated）。
- 每条给事件类型、一句事实、出处；可选建议落点与草稿。只报，不落盘。
- 角色不内置固定末节，没要求就不写。

## 决策与风险

子代理只报待确认点与遗留风险，决策由主会话做，要求可见可追溯。

- 返回格式：问题、需要拍板的点、建议（含推荐）、回退。缺要素退回重报。
- 每次 Agent 返回先过三道校验：自洽（结论与明细矛盾、并行工作项缺完工自检）、契约（结论或改动清单、凭证、待确认点与置信度、规范自查）、人工介入（验收口径、范围边界、不可逆操作、敏感路径拿不准）。
- 能自主决定的直接定，记一行「结论 + 理由 + 回退」到 `DECISIONS.md`；需要用户拍板的汇总一次问清；敏感或不可逆项必须问。
- 汇总报三个数：自主决定 N 项、待你确认 M 项、遗留风险 K 项。M>0 时不宣称交付。

## 派工契约

派工 prompt 必须给全六样；并行工作项再加两样。派发前跑 `scripts/delivery_dispatch.py --check`（`${CLAUDE_PLUGIN_ROOT}/scripts/`）校验，缺项先补；Agent 调用前 hook 会再查一次，缺项以 additionalContext 提示。

- 交付卡：`.claude/delivery/<id>/`，未建卡写「无」。
- 任务：一句话做什么。
- 上游产出：路径与节定位，不搬全文；无写「无」。
- 期望产出与落点：状态写 `delivery.json`，设计草稿 `design/`，草稿 `attachments/`，`TEST-DESIGN.md` 在卡根。
- 范围与禁做项：改动文件清单，禁仓库级格式化 / 生成 / 装依赖。
- 技能清单：项目特有必载项；团队强制触发已写在角色正文，不靠清单转述。
- 并行工作项：完工自检 + worktree 纪律；提交带 `Item: <工作项编号>` trailer，交付级提交带 `Delivery: <交付目录名>` trailer。

校验只查字段在不在，内容质量仍归主会话。
