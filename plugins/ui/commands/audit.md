---
description: "当用户要「页面质量审计、无障碍检查、响应式检查、设计规范违例检查、tokens/lint 质量核查」时使用。"
argument-hint: '<页面/范围或目标，如：审计全部后台页面的无障碍与响应式 / 检查设计系统漂移>'
allowed-tools: Skill, Read, Grep, Glob, Bash, TodoWrite
---

# /ui:audit

执行可测量、可验证的技术质量检查，形成分级报告；发现并记录问题，不在此做修复。

## 开工

- 用 Skill 工具加载 `ui:ui`，读 `references/quality-standards.md` 的「质量审计（audit）」、`references/accessibility.md`、`references/wcag-aa-checklist.md`、`references/design-criteria.md` 与 `references/design-tokens.md`。
- 用 TodoWrite 建阶段清单：定范围、分维度检查、取证、出报告。
- 确认审计范围、断点/主题覆盖与可用的自动检查工具。

## 流程

1. **自动与人工取证据**：按可用的浏览器/检测工具与静态检查取证；对比度、令牌、lint、键盘、响应式、语义逐项核；无法运行的项记录原因。
2. **五维检查并 0–4 评分**：Accessibility、Performance、Theming、Responsive、Implementation Integrity；给出每维关键发现与总分（20 分制）与评级带。
3. **实现完整性结论放开头**：判断实现是否表达了一个一致、产品特有的系统，引用已验证证据与检测发现，区分误报。
4. **分级报告**：每条问题标 P0–P3、位置、类别、影响、违反的 WCAG/标准（如适用）、修复建议；汇总系统性问题与正向发现；列出建议的后续修复方向（只列方向，不执行）。
5. **收尾**：给出扫描范围、命令/工具、未执行项与原因；报告关键结论先行。

## 边界

- 只审计不修复：不改代码、不改设计、不提交。
- 自动检查全绿不等于质量通过；不把检测器未覆盖的设计判断写成 PASS。
- 不审业务逻辑与需求合规；不把性能量化基准测试替代为静态推测。
- 结论先行：先给总分、评级与关键问题，再展开明细。
