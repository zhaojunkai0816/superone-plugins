---
description: "当用户要「UI 评审、界面评审、视觉评审、UX 评审、设计稿评审、评估页面设计好不好」时使用。"
argument-hint: '<页面/截图/设计稿或 URL，如：评审结算页设计稿 / 评估订单列表页的体验>'
allowed-tools: Skill, Read, Write, Edit, Grep, Glob, Bash, Agent, TodoWrite, AskUserQuestion
---

# /ui:critique

从专业设计与 UX 角度评估界面，产出问题、严重程度、证据与结论；只审不改。

## 开工

- 用 Skill 工具加载 `ui:ui`，读 `references/quality-standards.md` 与 `references/design-criteria.md`；按需读 `references/experience-architecture.md`、`references/visual-design.md`、`references/interaction-design.md`、`references/interface-patterns.md`。
- 用 TodoWrite 建阶段清单：定对象、设计评审、确定性/浏览器证据、综合、报告。
- 确认评审对象、界面模式、范围、参考板与设计规格；缺料如实标出。

## 流程

1. **定对象与基准**：解析为具体文件或 URL；基准是参考板、`DESIGN.md`、`design-tokens.json`、设计规格与状态清单；缺参考板标未验并按判定上限处理。
2. **A 设计评审**：评估设计独特性（去掉名称是否仍像该产品）、整体设计、认知负荷、情绪旅程、Nielsen 十项启发式（0–4 分）、角色走查（选 2–3 个相关角色）。先完成设计判断，再看检测结果。
3. **B 确定性与浏览器证据**：有检测/浏览器工具时跑自动检查与真实渲染证据，记录扫描范围、误报与未执行步骤；工具不可用如实说明。
   - 环境支持独立子代理时两路隔离并行；不支持时顺序执行并在报告首行标注 `DEGRADED: single-context (<原因>)`。
4. **综合报告**：写方法头、设计健康分（启发式表与评级带）、设计具体性结论、整体印象、2–3 条亮点、按优先级排的 3–5 条关键问题（P0–P3，含位置/原因/修复）、角色红旗、其他观察、全部发现表、未执行项与原因。
5. **收尾**：给出后续修复方向（不自动执行修改）；如用户接着要求修复，再进入对应修复工作。

## 边界

- 只审不改：不写代码、不改设计稿、不修改项目文件（报告按项目约定可落 `.claude/reports/`）。
- 不审业务逻辑、需求合规与代码质量；性能量化验证归性能专项。
- 不做「只看代码没看渲染却声称视觉通过」的结论；无法验证标未验。
- 报告结论先行、每个问题可追溯且可执行修复；不写过程元叙述。
