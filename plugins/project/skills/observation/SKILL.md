---
name: observation
description: "用户要「出 AI Coding 工程化复盘报告、看月度观测、查 skill 使用频率、找死 skill、查漏触发或过度触发、调 skill description」或提到观测台账时加载。对全局观测台账出维护视角报告与调优建议。"
user-invocable: true
argument-hint: "<观测范围，如：上月报告 / 只看当前项目；可省略>"
---

# 全局观测台账与调优报告

前置：`nexusops-observability` 需 Node ≥24 在 PATH。CLI 缺失或台账为空时如实报告无法观测，不编造数字。安装：`npm i -g @nexusops/plugins-observability`。

## 出报告

```bash
nexusops-observability report --since YYYY-MM-DD [--until ...] [--min-sample 20] [--budget 30] [--project <项目根>] [--out FILE]
```

- 月度复盘传上月首末日；看近 30 天省略 `--since`。
- 台账默认 `~/.nexusops/observation/`，用 `--ledger` 换其他台账。
- 只看某项目时加 `--project <项目根>`。
- 落盘用 `--out .claude/reports/project/observation/skill-usage-<YYYY-MM>.md`。
- CLI 缺失：`command -v nexusops-observability` 为空时如实报原因。
- 台账为空：先查 observability 是否启用、`AINMM_OBS_ENABLED` 是否关闭，再如实报原因。
- 「Token 成本与上下文水位」无数据但 skill 行有：observability 的 mod 未生效（版本不足或升级后未重启），如实标注，不影响前面几节。

## 核对数据来源与覆盖

- 快照或意图覆盖率低：声明死 skill、漏触发、过度触发几节可信度受限，不硬凑结论。
- observability mod 覆盖率低：声明 Token 成本与上下文水位样本薄、不可跨口径环比。
- 纠正密度无数据：旧版 CLI 无 `friction` 子命令，或 self-improving 未上报，如实标注，不影响前面几节。
- 覆盖率随新数据积累自然回升。

## 读指标

口径由 CLI 钉死，模型只解释。样本底线：任何率值分母不足 20 个会话，标「样本不足」，不下结论。

| 指标 | 定义 | 判读 |
| --- | --- | --- |
| 消费总览 | 三类消费的次数、会话数与 agent 分母 | 频率是背景，价值在交叉 |
| 死 skill | 窗口内装了却零触发、零直读 | 先排除近期才装、场景少见；合并下线需确认 |
| 漏触发 | 领域意图命中却零触发、零直读 | 意图、相关编辑、零触发三者齐了才是重嫌疑 |
| 过度触发 | 触发了既无领域意图也无相关编辑 | 说明 description 边界太宽 |
| Token 成本 | 每轮 token 按归属、模型、会话统计 | 仅 mod 会话在分母 |
| 上下文水位 | 会话上下文峰值 | 45-55% 是经验警戒线，超线是压缩候选 |
| Harness 成本 | 常驻暴露字节与项目 skills 体积 | 高暴露、零使用、update 陈旧就抽检 |
| 产出归因 | 会话产出的 commit | 回答 token 烧出了哪些 commit |
| 工具失败 | 反复失败的命令与报错 | 错误重复基线，候选不自动落盘 |
| outcome | 收尾自报的 success / failure | 存疑判定见反馈回路 |
| 纠正密度 | 每会话的纠正次数，按出问题的层和类型分布 | 先看集中在哪层；跨项目反复出现说明插件该改；样本不足只作线索 |

口径说明：

- 三类消费是 skill（模型调用）、skill-read（Read 直读）、agent（派子代理），报告里分列。
- 意图分桶按关键词近似，宁可漏报不可误报；有编辑但 head 无变化，只算探索线索。

## 报告分段

报告栏目由 CLI 输出，模型只在「反馈建议」一节补写（写什么见「写反馈建议与落盘」）。

- `--budget` 默认 30；超限时压一行保留线索，全量传 `0`。

## 写反馈建议与落盘

- 每条写「指标行 → 现象 → 处置」三格，处置限四类：调 description、合并下线、分级调整、指路质量优化（项目级加载 `better-project:project-harness`，插件级走 `/better-harness:optimize`）。
- 样本不足的行不下结论；每条必须能回指一行指标。
- `--out` 已写就把反馈建议补进同一文件；否则整份写 `.claude/reports/project/observation/`。

## 反馈回路

| 信号 | 处置 |
| --- | --- |
| 漏触发 | 补触发词，按 skill description 的触发写法补 |
| 过度触发 | 收紧 description 边界，用反例查询集测 |
| 死 skill | 先排除近期才装、场景少见；合并下线需用户确认 |
| 工具失败的反复失败命令 | 修环境，或把前置检查写进项目 `/project-workspace` 命令 |
| 工具失败的工具异常 | 核对使用姿势或环境 |
| 工具失败的固化线索 | 判该知识该放项目还是进插件库（见「跨项目反复出现的问题：该改插件」） |
| outcome 存疑 | 跨 ≥2 会话全败且 ≥2 次，交 update 处置 |
| 某层问题特别集中 | 按层补触发词、流程、知识或前置检查 |
| 跨项目反复出现 | 同一层或 skill 跨 ≥2 项目 → 判该改插件还是留项目 |
| 反模式分级 | P0 进 rules 红线，P1 进完整清单，P2 进 review 建议 |

- 按问题所在的层定改法：description 补触发词，skill 正文改流程，reference 或 rule 补知识，scripts 修前置检查。
- 观测只列清单，不自动改；调优后同步版本、push、重启生效。
- 下个窗口验证：漏触发该领域的零触发会话数应下降。

## 跨项目反复出现的问题：该改插件

同一类问题（某种反复纠正、某个 skill 的老毛病）在多个项目都出现，就不是单个项目的事，而是插件本身该改。查法：按项目各跑一次 `nexusops-observability report --project <项目根>`，比对「纠正密度」里这类问题出在哪一层、哪个 skill。

1. 同一层、同一个 skill 在 ≥2 个项目出现 → 记成插件改进候选。
2. 候选要按 `project:self-improving` 的「一条知识留在项目，还是进插件库」几道判定过：跨项目这一关不过，就留在项目里；过了才提议搬进插件库。
3. 提议只给证据（出现在几个项目、多少条、一行例子）、改哪个文件、怎么改；不直接改插件库，也不自动提 PR。
4. 维护者在插件仓按仓库发版流程改并发版；下一个观测周期再看这类问题是否变少。

## 红线与局限

- 只出聚合指标与文件路径，不输出 prompt 明文或代码内容，不归因个人。
- 台账、明细库在全局 `~/.nexusops/observation/`（权限 700/600），不进 git、不上传，仅本地按需人工查询。
- 报告与建议不引用明文。
- 漏触发与过度触发是候选信号，不是定罪。
- 不手算指标：数字只出自 `nexusops-observability report`，模型只解释。
- 已知局限写进报告「数据来源与覆盖」：子代理 hook 未验证、意图分桶是关键词近似、mod 事件仅 Claude Code ≥v2.1.287、err 判定是尽力解析。
- 人读查看走观测报告（`nexusops-observability report` 输出），终端不设人读时间线。
