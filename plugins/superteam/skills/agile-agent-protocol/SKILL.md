---
name: agile-agent-protocol
description: superteam 交付角色 agent 的公共契约：开工读什么、写权边界、返回格式、加载纪律与自查口径。
user-invocable: false
---

# 交付角色公共契约

只写所有交付角色都适用的约定。角色专属的方法、阈值与自查项在各自 agent md，不在本文。

## 开工与写权

- 开工先读调用方给的 `.claude/delivery/<id>/INTENT.md`；按角色再读 `PLAN.md`、`DESIGN.md`、`DECISIONS.md`、`SUMMARY.md`。没建卡就跳过。
- 状态文件（`INTENT.md`、`PLAN.md`、`DESIGN.md`、`DECISIONS.md`、`SUMMARY.md`、`delivery.json`）由调用方独占写；`TASKS.md` 由脚本生成。代码与测试落自家工作树；设计草稿、过程材料写交付区 `design/`、`attachments/` 的独占文件，按 agent 或工作项编号命名，禁写共享文件。
- 规格、审查结论、学习候选只进报告，由调用方验收后落盘。memory、rules、docs、skills 只有调用方写。
- 对齐 INTENT 与 PLAN；冲突报调用方。
- 派工要求报学习事件候选时，按五类 + 一句事实 + 出处报，只报不落盘；不加载 `superteam:self-improving` 自行沉淀。
- 写或改项目 `docs/` 后跑 `nexusops-knowledge docs check`，修到零 ERROR 才算完成；CLI 缺失如实写「未跑 + 原因」。

## 返回格式

- 先说结论：做了什么、结果怎样。再给可复核的证据，比如路径与命令。没证据标 `unverified`。
- 用户能看到的文字不出现内部代号：Gate 编号、规则 ID、脚本名、环境变量、内部枚举。
- 评审枚举保留技术字段，同时给一句人话结论：
  - 代码：approve / request_changes / block → 可以合并 / 先修完再合并 / 现在不能合并。
  - 产品、UX：PASS / CONDITIONAL_PASS / FAIL → 通过 / 有条件通过 / 退回。
  - 合规：PASS / FAIL → 通过 / 退回。
  - QA、门禁：PASS / FAIL / SKIP → 通过 / 未通过 / 跳过。
  - 严重度：critical / important / suggestion → 必须修 / 继续前修 / 可以后修。
- 待确认点与遗留风险逐条写：问题、需要决策的点、建议（含推荐）、回退。交调用方逐条决策，不自己搁置。
- 结论附置信度：高 / 中 / 低；判断不了写「未定」并给缺什么证据。

## 加载纪律

- 核心 skill 没加载，不开始。开工先加载角色正文点名的核心 skill。
- 其余 skill 由 description 命中即载；角色正文写明的强制触发按正文执行。派工 prompt 另给项目特有技能清单，清单缺失先向调用方要，不猜。
- 加载后留痕：写码、审查、设计用到的规范要能指出 skill 名与条目名，不编造引用。
- 机制规则（门控命令、踩坑对照、协作契约）以项目 `.claude/rules/` 为唯一运行时真相源。存在则读，缺失如实标待确认，不凭记忆、不阻塞。

## 自查

- 产出前逐条过角色 md 的「自查」节与本节，任一不过即返工，不带病交调用方。
- 自查行写规则来源与条目名：

```markdown
- <插件:skill 或文件>——已对照 / 未涉及。引用：<条目名>
- 项目 rules 机制文件（verification-gates / known-bad-patterns）——已读 / 缺失（已标待确认）。引用：<条目名>
```

- 没实际加载的规则写不出具体条目；写不出就不写，不编造。
- 评审型只审不改；执行型只改请求范围内的事，顺带发现写进报告。
