---
description: "基于观测台账与交付过程文件做经验沉淀与 skill 优化（手动触发）：找可复用经验、重复操作、失败模式与 skill 缺口，分类后落盘或派相关 agent 优化。"
argument-hint: "<分析范围或时间窗，如：最近一周 / 只沉淀当前项目；可省略，默认最近一次运行至今>"
allowed-tools: Read, Glob, Grep, Bash, Write, Edit, Agent, Skill, TodoWrite, AskUserQuestion
---

# /superteam:self-improve —— 观测与交付过程驱动的沉淀

本命令不是任务收尾动作，而是按时间窗分析可观测数据与交付过程文件，判断哪些经验值得沉淀、哪些 skill 需要优化。默认只出方案，确认后落盘。

## 开工

- 加载 `superteam:self-improving`（MANDATORY）取学习事件判定与落点路由；需要读观测口径时加载 `superteam:observation`。
- 用 TodoWrite 建五阶段：取证、分析、分类、确认、落盘。进入置 in_progress，完成置 completed。
- 开跑先预告决策点：时间窗、分析范围、哪些项落盘、哪些 skill 要改。
- `$ARGUMENTS` 当自由文本理解：给了时间窗就用它；点名项目或类别就缩小范围。
- 报告目录缺省 `.claude/reports/superteam/self-improve/<YYYYMMDD-HHmmss>/`；先建目录并确保 `.claude/reports/.gitignore` 存在。

## 取证

按时间窗收集证据，缺数据如实标「无数据」，不编造：

| 来源 | 位置 | 读什么 |
| --- | --- | --- |
| 观测台账 | `~/.nexusops/observation/events.log` | skill 调用、失败、纠正、绕过、过度触发、outcome |
| 交付报告 | `.claude/reports/` | harness review / optimize / 交付报告 |
| 交付过程 | `.claude/delivery/`、`.claude/handoff/` | 交付卡、交接、阶段摘要 |
| 任务过程 | `.claude/specs/`、`.claude/todo/`、`.claude/plans/` | 需求、待办、过程计划 |
| 提交 | `git log --since=<时间窗>` | 重复改动、返工、提交说明 |
| 用户纠正 | 会话记录或用户口述 | 明确纠正过的做法与偏好 |

- 观测台账缺失或为空标 `SKIP(无数据)`，不推出结论。
- 交付过程文件按时间窗过滤，只读不写。
- 完成判据：每个来源有「读到 / 无数据」结论；证据带路径或事件行号。

## 分析

按五类信号找候选，每条带证据：

| 信号 | 证据 | 候选 |
| --- | --- | --- |
| 重复操作 | 同一命令、脚本或流程多次出现 | 固化成 skill 或脚本 |
| 失败模式 | 同一失败原因反复出现，或同命令重试多次 | 补规则、补测试、改 skill |
| 纠正与绕过 | 用户反复纠正，或组件被跳过不用 | 修 description、改流程 |
| skill 触发问题 | 漏触发、过度触发、触发后不遵从、无收益 | 调 description、合并、下线 |
| 交付瓶颈 | 等待、返工、交接丢失、门禁反复失败 | 改门禁、改编排、补上下文 |

- 只报有证据的候选；证据不足写「证据不足」，不硬凑结论。
- 同一信号在多处出现时合并为一条，保留最强证据。

## 分类与处置

每条候选给一个落点：

| 落点 | 处置 | 执行者 |
| --- | --- | --- |
| memory | 本机教训，写记忆条目 | 主会话 |
| rules | 团队红线 | 主会话，逐项确认 |
| docs | 长期知识或 SOP | `superteam:knowledge-author` 起草 |
| skill 优化 | 改 description、正文、reference 或脚本 | 主会话按 `better-harness:better-skill` 方法修改 |
| 新 skill | 重复操作稳定且跨任务复用 | 主会话按 `better-harness:better-skill` 方法新建 |

- 改完按 `better-harness` 的组件评审方法复评，独立评审派 `better-harness:component-reviewer`。
- 派 knowledge-author 时给六项：目标、输入路径、输出契约、完成判据、停止条件、允许读取范围。
- rules 的语义修改逐项确认，不自动改。
- 只报不确定的候选，写「证据不足」，不硬凑结论。

## 确认与落盘

- 先给人话摘要：最值得沉淀的三条、最该优化的 skill、证据不足项。
- 用 AskUserQuestion 分批确认，单次最多 4 题；低风险 memory 与 docs 可批量确认，rules / skill 修改逐项确认。
- 用户说「只看方案」时停在确认门，不写项目文件。
- 落盘后复验：memory check、docs check、组件机检；skill 修改由 `better-harness:component-reviewer` 复评。
- 报告落 `<报告目录>/plan.md`，固定字段：

```text
status: PASS | FAIL(原因) | SKIP(无数据)
window: 时间窗
sources: 每个来源读到 / 无数据
candidates: 候选清单，每条带证据与落点
applied: 已落盘项
skipped: 未做项与原因
unverified: 证据不足或未验证项
```

## 门控与失败

- 三态：`PASS`、`FAIL(原因)`、`SKIP(原因)`。无观测数据标 `SKIP(无数据)`，不推出结论。
- 同一 skill 修改返工上限两轮；超限停下问用户。
- 停下问人的条件：删除、合并、rules 语义修改、范围变化、报告目录不可写。
- 只改确认过的载体；组件修改按 `better-harness:better-skill` 方法执行并复评，不直接手改。

## 收尾

- 第一句给结论：沉淀 N 条、优化 M 个组件、仍有待确认。
- 给报告路径与下一步建议：项目级组件问题加载 `better-project:project-harness`，插件级走 `/better-harness:optimize`；机械漂移走 `/superteam:project-sync`；知识库整理走 `/superteam:knowledge`。
- 用户可见文本说人话，内部指标名只留在证据表。
